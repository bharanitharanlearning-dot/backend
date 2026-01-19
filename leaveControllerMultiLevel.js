import { sendLeaveApprovalEmail, sendLeaveRejectionEmail } from '../utils/emailService.js';
import pool from '../config/db.js';
import moment from 'moment';
import { getApprovalWorkflow, canApproveLeave, getPendingLeavesForApprover } from '../utils/leaveApprovalHelper.js';

/**
 * Updated Approve Leave with Multi-Level Approval Support
 * 
 * This function handles the new multi-level approval workflow:
 * - Developer + Employee -> Manager (1st) -> HR (2nd)
 * - Recruiter/Finance + Employee -> HR only
 * - HR/Manager/IT Operations -> TL
 * - TL -> Superadmin
 */
export const approveLeaveMultiLevel = async (req, res) => {
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();

        const { id } = req.params;
        const { comments } = req.body;
        const approver_id = req.user.emp_id;
        const approver_role = req.user.role_name;

        // Get leave application with employee details
        const [leaves] = await connection.query(
            `SELECT la.*, e.reporting_manager_id, e.role_id, e.department_id,
                    u.email, u.name, lt.leave_name, lt.leave_code,
                    r.role_name as employee_role, d.department_name
             FROM leave_applications la
             JOIN employees e ON la.employee_id = e.id
             JOIN users u ON e.user_id = u.id
             JOIN leave_types lt ON la.leave_type_id = lt.id
             LEFT JOIN roles r ON e.role_id = r.id
             LEFT JOIN departments d ON e.department_id = d.id
             WHERE la.id = ?`,
            [id]
        );

        if (leaves.length === 0) {
            await connection.rollback();
            return res.status(404).json({ success: false, message: 'Leave not found' });
        }

        const leave = leaves[0];

        if (leave.status !== 'pending') {
            await connection.rollback();
            return res.status(400).json({ success: false, message: 'Leave already processed' });
        }

        // Check if user can approve this leave
        console.log(`🔍 Approval Request - ID: ${id}, Approver: ${approver_id} (${approver_role})`);
        console.log('Leave Data:', {
            leaveId: leave.id,
            employeeId: leave.employee_id,
            status: leave.status,
            currentLevel: leave.current_approval_level
        });

        const approvalCheck = await canApproveLeave(id, approver_id, approver_role);
        console.log('✅ Approval Check Result:', approvalCheck);

        if (!approvalCheck.canApprove) {
            await connection.rollback();
            return res.status(403).json({
                success: false,
                message: approvalCheck.message
            });
        }

        // Get approval workflow
        const workflow = await getApprovalWorkflow(leave.employee_id);
        const currentLevel = leave.current_approval_level || 1;

        // Update based on approval level
        if (currentLevel === 1) {
            // First level approval
            await connection.query(
                `UPDATE leave_applications 
                 SET first_approver_id = ?, 
                     first_approved_at = NOW(), 
                     first_approver_comments = ?,
                     current_approval_level = ?
                 WHERE id = ?`,
                [approver_id, comments || null, workflow.requiresTwoLevels ? 2 : 1, id]
            );

            // If only one level required, mark as approved and deduct balance
            if (!workflow.requiresTwoLevels) {
                await connection.query(
                    `UPDATE leave_applications 
                     SET status = 'approved', approved_by = ?, approved_at = NOW(), approver_comments = ?
                     WHERE id = ?`,
                    [approver_id, comments || null, id]
                );

                // Deduct balance
                await deductLeaveBalance(connection, leave);

                await connection.commit();

                // Send approval email
                const employeeData = { name: leave.name, email: leave.email };
                const approverData = { name: req.user.name, email: req.user.email };

                sendLeaveApprovalEmail(employeeData, leave, approverData)
                    .catch(err => console.error("Email Error:", err));

                return res.json({
                    success: true,
                    message: 'Leave approved successfully & Email sent'
                });
            } else {
                // Two levels required, waiting for second approval
                await connection.commit();
                return res.json({
                    success: true,
                    message: `First level approval completed. Waiting for ${workflow.secondApproverRole} approval.`
                });
            }
        } else if (currentLevel === 2) {
            // Second level approval
            await connection.query(
                `UPDATE leave_applications 
                 SET second_approver_id = ?, 
                     second_approved_at = NOW(), 
                     second_approver_comments = ?,
                     status = 'approved',
                     approved_by = ?,
                     approved_at = NOW(),
                     approver_comments = ?
                 WHERE id = ?`,
                [approver_id, comments || null, approver_id, comments || null, id]
            );

            // Deduct balance
            await deductLeaveBalance(connection, leave);

            await connection.commit();

            // Send approval email
            const employeeData = { name: leave.name, email: leave.email };
            const approverData = { name: req.user.name, email: req.user.email };

            sendLeaveApprovalEmail(employeeData, leave, approverData)
                .catch(err => console.error("Email Error:", err));

            return res.json({
                success: true,
                message: 'Leave fully approved successfully & Email sent'
            });
        }

    } catch (error) {
        await connection.rollback();
        console.error("Approve Error:", error);
        res.status(500).json({ success: false, message: error.message });
    } finally {
        connection.release();
    }
};

/**
 * Helper function to deduct leave balance
 */
async function deductLeaveBalance(connection, leave) {
    const leaveYear = moment(leave.from_date).year();
    const leaveMonth = moment(leave.from_date).month() + 1;

    // Check if this leave type requires balance deduction
    const isExemptFromBalance = ['LOP', 'OD', 'CO'].includes(leave.leave_code);

    if (!isExemptFromBalance) {
        // First try to update specific month bucket
        const [updateResult] = await connection.query(
            `UPDATE leave_balances 
             SET used = used + ?, balance = balance - ?
             WHERE employee_id = ? AND leave_type_id = ? AND year = ? AND month = ?`,
            [leave.number_of_days, leave.number_of_days, leave.employee_id, leave.leave_type_id, leaveYear, leaveMonth]
        );

        // If no rows affected (old data might not have month?), try Year only (Fallback)
        if (updateResult.affectedRows === 0) {
            await connection.query(
                `UPDATE leave_balances 
                 SET used = used + ?, balance = balance - ?
                 WHERE employee_id = ? AND leave_type_id = ? AND year = ? AND month IS NULL`,
                [leave.number_of_days, leave.number_of_days, leave.employee_id, leave.leave_type_id, leaveYear]
            );
        }
    }
}

/**
 * Updated Reject Leave with Multi-Level Approval Support
 */
export const rejectLeaveMultiLevel = async (req, res) => {
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();

        const { id } = req.params;
        const { rejection_reason } = req.body;
        const rejector_id = req.user.emp_id;
        const rejector_role = req.user.role_name;

        const [leaves] = await connection.query(
            `SELECT la.*, e.reporting_manager_id, u.email, u.name, lt.leave_name
             FROM leave_applications la
             JOIN employees e ON la.employee_id = e.id
             JOIN users u ON e.user_id = u.id
             JOIN leave_types lt ON la.leave_type_id = lt.id
             WHERE la.id = ?`,
            [id]
        );

        if (leaves.length === 0) {
            await connection.rollback();
            return res.status(404).json({ success: false, message: 'Leave not found' });
        }

        const leave = leaves[0];

        // Check if user can reject this leave
        const approvalCheck = await canApproveLeave(id, rejector_id, rejector_role);

        if (!approvalCheck.canApprove) {
            await connection.rollback();
            return res.status(403).json({
                success: false,
                message: 'Not authorized to reject this leave'
            });
        }

        if (leave.status !== 'pending') {
            await connection.rollback();
            return res.status(400).json({ success: false, message: 'Leave already processed' });
        }

        await connection.query(
            `UPDATE leave_applications 
             SET status = 'rejected', rejected_by = ?, rejected_at = NOW(), rejection_reason = ? 
             WHERE id = ?`,
            [rejector_id, rejection_reason || 'No reason', id]
        );

        await connection.commit();

        // Send Email
        const employeeData = { name: leave.name, email: leave.email };
        const rejectorData = { name: req.user.name };

        sendLeaveRejectionEmail(employeeData, leave, rejectorData)
            .catch(err => console.error("Email Error:", err));

        res.json({ success: true, message: 'Leave rejected successfully & Email sent' });

    } catch (error) {
        await connection.rollback();
        console.error("Reject Error:", error);
        res.status(500).json({ success: false, message: error.message });
    } finally {
        connection.release();
    }
};

/**
 * Updated Get Pending Leaves with Multi-Level Approval Support
 */
export const getPendingLeavesMultiLevel = async (req, res) => {
    try {
        const role = req.user.role_name;
        const emp_id = req.user.emp_id;

        const leaves = await getPendingLeavesForApprover(emp_id, role);

        res.json({
            success: true,
            data: leaves
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching pending leaves',
            error: error.message
        });
    }
};
