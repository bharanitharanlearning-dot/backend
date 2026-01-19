import { sendLeaveApprovalEmail, sendLeaveRejectionEmail } from '../utils/emailService.js';
import pool from '../config/db.js';
import moment from 'moment';

export const applyLeave = async (req, res) => {
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();

        const { leave_type_id, from_date, to_date, reason, is_half_day } = req.body;
        const employee_id = req.user.emp_id;

        // Calculate days
        const start = moment(from_date);
        const end = moment(to_date);
        let number_of_days = end.diff(start, 'days') + 1;

        if (is_half_day) {
            number_of_days = 0.5;
        }

        // Check overlapping
        const [overlapping] = await connection.query(
            `SELECT * FROM leave_applications
             WHERE employee_id = ? AND status != 'rejected' AND status != 'cancelled'
             AND ((from_date BETWEEN ? AND ?) OR (to_date BETWEEN ? AND ?))`,
            [employee_id, from_date, to_date, from_date, to_date]
        );

        if (overlapping.length > 0) {
            await connection.rollback();
            return res.status(400).json({
                success: false,
                message: 'Leave already applied for this period'
            });
        }

        // Validation for LOP/OD vs Regular Leaves
        const [leaveType] = await connection.query('SELECT * FROM leave_types WHERE id = ?', [leave_type_id]);
        if (leaveType.length === 0) {
            await connection.rollback();
            return res.status(400).json({ success: false, message: 'Invalid leave type' });
        }

        const typeCode = leaveType[0].leave_code;
        const isExemptFromBalance = ['LOP', 'OD', 'CO'].includes(typeCode);

        // Check Balance (if not exempt)
        if (!isExemptFromBalance) {
            const currentYear = moment(from_date).year();
            const currentMonth = moment(from_date).month() + 1;

            // Get total balance available for the year/month
            const [balances] = await connection.query(
                `SELECT * FROM leave_balances 
                 WHERE employee_id = ? AND leave_type_id = ? AND year = ? AND month = ?
                 AND balance > 0`,
                [employee_id, leave_type_id, currentYear, currentMonth]
            );

            const totalAvailable = balances.reduce((sum, b) => sum + parseFloat(b.balance), 0);

            if (totalAvailable < number_of_days) {
                await connection.rollback();
                return res.status(400).json({
                    success: false,
                    message: `Insufficient leave balance. Available: ${totalAvailable}, Requested: ${number_of_days}`
                });
            }
        }

        // Insert Application
        const [result] = await connection.query(
            `INSERT INTO leave_applications 
             (employee_id, leave_type_id, from_date, to_date, number_of_days, is_half_day, reason, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`,
            [employee_id, leave_type_id, from_date, to_date, number_of_days, is_half_day ? 1 : 0, reason]
        );

        await connection.commit();

        res.status(201).json({
            success: true,
            message: 'Leave application submitted successfully',
            data: { id: result.insertId }
        });

    } catch (error) {
        await connection.rollback();
        console.error('Apply Leave Error:', error);
        res.status(500).json({
            success: false,
            message: 'Error applying leave',
            error: error.message
        });
    } finally {
        connection.release();
    }
};

export const approveLeave = async (req, res) => {
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();

        const { id } = req.params;
        const { comments } = req.body;
        const approver_id = req.user.emp_id;
        const approver_role = req.user.role_name;

        // Get leave application with USER details (for email)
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

        // === CUSTOM APPROVAL FLOW LOGIC ===

        // Fetch Applicant Details with Department & Role
        const [applicantData] = await connection.query(
            `SELECT e.id, r.role_name, d.department_name, e.reporting_manager_id
             FROM employees e
             JOIN roles r ON e.role_id = r.id
             LEFT JOIN departments d ON e.department_id = d.id
             WHERE e.id = ?`,
            [leave.employee_id]
        );
        const applicant = applicantData[0];
        const applicantRole = applicant.role_name.toLowerCase();
        const applicantDept = applicant.department_name; // Case sensitive usually, but we check specific names

        let nextStatus = 'approved'; // Default goal
        let isAuthorized = false;

        // Approver Role
        const approverRole = req.user.role_name.toLowerCase();
        const approverId = req.user.emp_id;

        console.log(`>>> APPROVAL CHECK: Applicant [id:${leave.employee_id} role:${applicantRole} dept:${applicantDept}] approved by [id:${approverId} role:${approverRole}]`);

        // --- RULE 1: Developer + Employee ---
        // Flow: Manager -> HR
        if (applicantDept === 'Developer' && applicantRole === 'employee') {
            if (leave.status === 'pending') {
                // Step 1: Manager must approve
                if (approverRole === 'manager' || (applicant.reporting_manager_id === approverId)) {
                    isAuthorized = true;
                    nextStatus = 'approved_by_manager'; // Intermediate state
                }
            } else if (leave.status === 'approved_by_manager') {
                // Step 2: HR must approve
                if (approverRole === 'hr') {
                    isAuthorized = true;
                    nextStatus = 'approved'; // Final state
                }
            }
        }

        // --- RULE 2: Recruiter/Finance/Marketing + Employee OR INTERN ---
        // Flow: HR Only (Direct approval, skip manager)
        else if (
            ((applicantDept === 'Recruiter' || applicantDept === 'Finance' || applicantDept === 'Marketing') && applicantRole === 'employee') ||
            applicantRole === 'intern'
        ) {
            if (approverRole === 'hr') {
                isAuthorized = true;
                nextStatus = 'approved';
            }
        }

        // --- RULE 3: HR, Manager, IT Operation ---
        // Flow: TL approves
        else if (applicantRole === 'hr' || applicantRole === 'manager' || applicantDept === 'IT Operation') {
            // Note: "IT Operation" employees fall here too.
            if (approverRole === 'tl') {
                isAuthorized = true;
                nextStatus = 'approved';
            }
        }

        // --- RULE 4: TL ---
        // Flow: Superadmin approves
        else if (applicantRole === 'tl') {
            if (approverRole === 'superadmin') {
                isAuthorized = true;
                nextStatus = 'approved';
            }
        }

        // --- RULE 5: Removed (Merged with Rule 2) ---

        // --- RULE 6: FALLBACK - Employees reporting to TL ---
        // If employee reports to TL (and not covered by above rules), TL can approve
        else if (applicantRole === 'employee' && applicant.reporting_manager_id === approverId && approverRole === 'tl') {
            isAuthorized = true;
            nextStatus = 'approved';
        }

        // --- RULE 7: HR GENERAL APPROVAL ---
        // HR can approve any employee's leave (not TL, Manager, or higher roles)
        // This is a fallback for departments not covered by specific rules
        if (approverRole === 'hr' && applicantRole === 'employee' && !isAuthorized) {
            isAuthorized = true;
            nextStatus = 'approved';
        }

        // --- FALLBACK / SUPERADMIN OVERRIDE ---
        // Superadmin can approve anything (except maybe TL which is explicit above, but let's allow general override)
        if (approverRole === 'superadmin' && !isAuthorized) {
            isAuthorized = true;
            nextStatus = 'approved';
        }

        if (!isAuthorized) {
            await connection.rollback();
            return res.status(403).json({
                success: false,
                message: `Not authorized. Logic: ${applicantDept} ${applicantRole} needs approval from correct role. Current Status: ${leave.status}`
            });
        }

        await connection.query(
            `UPDATE leave_applications SET status = ?, approved_by = ?, approved_at = NOW(), approver_comments = ? WHERE id = ?`,
            [nextStatus, approver_id, comments || null, id]
        );

        // Only deduct balance if FINAL approval
        if (nextStatus === 'approved') {
            // Note: from_date determines the bucket
            const leaveYear = moment(leave.from_date).year();
            const leaveMonth = moment(leave.from_date).month() + 1;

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

        await connection.commit();

        if (nextStatus === 'approved') {
            const employeeData = { name: leave.name, email: leave.email };
            const approverData = { name: req.user.name, email: req.user.email };

            sendLeaveApprovalEmail(employeeData, leave, approverData)
                .catch(err => console.error("Email Error:", err));
        }

        res.json({
            success: true,
            message: nextStatus === 'approved' ? 'Leave approved successfully' : 'Approval recorded. Next status: ' + nextStatus
        });

    } catch (error) {
        await connection.rollback();
        console.error("Approve Error:", error);
        res.status(500).json({ success: false, message: error.message });
    } finally {
        connection.release();
    }
};

export const rejectLeave = async (req, res) => {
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

        const canReject = (rejector_role.toLowerCase() === 'hr' || rejector_role === 'superadmin' ||
            (leave.reporting_manager_id && leave.reporting_manager_id === rejector_id));

        if (!canReject) {
            await connection.rollback();
            return res.status(403).json({ success: false, message: 'Not authorized' });
        }

        await connection.query(
            `UPDATE leave_applications SET status = 'rejected', rejected_by = ?, rejected_at = NOW(), rejection_reason = ? WHERE id = ?`,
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


export const holdLeave = async (req, res) => {
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();

        const { id } = req.params;
        const { reason } = req.body;
        const holder_id = req.user.emp_id;
        const holder_role = req.user.role_name;

        const [leaves] = await connection.query(
            `SELECT la.*, e.reporting_manager_id 
             FROM leave_applications la
             JOIN employees e ON la.employee_id = e.id
             WHERE la.id = ?`,
            [id]
        );

        if (leaves.length === 0) {
            await connection.rollback();
            return res.status(404).json({ success: false, message: 'Leave application not found' });
        }

        const leave = leaves[0];

        const canHold = holder_role === 'hr' ||
            holder_role === 'superadmin' ||
            (leave.reporting_manager_id && leave.reporting_manager_id === holder_id);

        if (!canHold) {
            await connection.rollback();
            return res.status(403).json({ success: false, message: 'You are not authorized to hold this leave' });
        }

        await connection.query(
            `UPDATE leave_applications 
             SET status = 'on_hold', hold_reason = ? 
             WHERE id = ?`,
            [reason || 'No reason provided', id]
        );

        await connection.commit();
        res.json({ success: true, message: 'Leave put on hold successfully' });

    } catch (error) {
        await connection.rollback();
        res.status(500).json({ success: false, message: 'Error holding leave', error: error.message });
    } finally {
        connection.release();
    }
};


export const getLeaveBalance = async (req, res) => {
    try {
        const userId = req.user.id;
        const [employeeData] = await pool.query(
            `SELECT id FROM employees WHERE user_id = ?`,
            [userId]
        );

        if (employeeData.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Employee record not found'
            });
        }

        const employee_id = employeeData[0].id;
        const currentYear = moment().year();
        const currentMonth = moment().month() + 1;

        console.log('>>> DEBUG ACTIVE BALANCE: EmpID=', employee_id, 'Year=', currentYear, 'Month=', currentMonth);

        const [balances] = await pool.query(
            `SELECT lb.*, lt.leave_name, lt.leave_code, lt.is_carry_forward
             FROM leave_balances lb
             JOIN leave_types lt ON lb.leave_type_id = lt.id
             WHERE lb.employee_id = ? AND lb.year = ? AND lb.month = ? 
             AND lt.is_active = TRUE
             ORDER BY lt.leave_code`,
            [employee_id, currentYear, currentMonth]
        );

        if (balances.length === 0) {
            return res.json({
                success: true,
                data: [],
                message: 'No Balance! Debug: EmpID=' + employee_id + ' Year=' + currentYear + ' Month=' + currentMonth,
                year: currentYear,
                month: currentMonth
            });
        }

        res.json({
            success: true,
            data: balances,
            year: currentYear,
            month: currentMonth
        });
    } catch (error) {
        console.error('Error in getLeaveBalance:', error);
        res.status(500).json({
            success: false,
            message: 'Error fetching leave balance',
            error: error.message
        });
    }
};

export const migrateToLeavesCycles = async (req, res) => {
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();

        console.log('Starting leave balance migration to 25th-cycle...');

        // Get all leave_balances that don't have cycle dates yet
        // Include NULL month values
        const [balances] = await connection.query(
            `SELECT id, year, month FROM leave_balances 
             WHERE cycle_start_date IS NULL OR cycle_end_date IS NULL`
        );

        console.log(`Found ${balances.length} records to migrate`);

        let updated = 0;
        let skipped = 0;

        for (const balance of balances) {
            let cycleStart, cycleEnd;

            // Handle NULL month - use current month as fallback
            const month = balance.month || moment().month() + 1;
            const year = balance.year;

            if (!year) {
                console.warn(`⚠️  Skipping record ${balance.id} - Missing year`);
                skipped++;
                continue;
            }

            // Calculate cycle dates based on month
            if (month === 1) {
                cycleStart = `${year}-01 - 25`;
                cycleEnd = `${year}-02 - 24`;
            } else if (month === 12) {
                cycleStart = `${year} -12 - 25`;
                cycleEnd = `${year + 1}-01 - 24`;
            } else {
                cycleStart = `${year} -${String(month).padStart(2, '0')} -25`;
                cycleEnd = `${year} -${String(month + 1).padStart(2, '0')} -24`;
            }

            try {
                await connection.query(
                    `UPDATE leave_balances 
                     SET cycle_start_date = ?, cycle_end_date = ?
                WHERE id = ? `,
                    [cycleStart, cycleEnd, balance.id]
                );

                updated++;
            } catch (updateError) {
                console.error(`Error updating record ${balance.id}: `, updateError);
                skipped++;
            }
        }

        await connection.commit();

        console.log(`✅ Migration completed.Updated ${updated} records, Skipped ${skipped}.`);

        res.json({
            success: true,
            message: `Migration completed successfully.Updated ${updated} records.`,
            updated,
            skipped,
            timestamp: new Date().toISOString()
        });

    } catch (error) {
        await connection.rollback();
        console.error('Migration error:', error);
        res.status(500).json({
            success: false,
            message: 'Migration failed',
            error: error.message
        });
    } finally {
        connection.release();
    }
};





// export const getLeaveBalance = async (req, res) => {
//     try {
//         const currentYear = moment().year();
//         const currentMonth = moment().month() + 1;

//         // DEBUG: Check what we're searching for
//         console.log('====== DEBUG getLeaveBalance ======');
//         console.log('req.user:', req.user);
//         console.log('req.user.emp_id:', req.user.emp_id);
//         console.log('Searching for Year:', currentYear, 'Month:', currentMonth);

//         const [balances] = await pool.query(
//             `SELECT lb.*, lt.leave_name, lt.leave_code, lt.is_carry_forward
//              FROM leave_balances lb
//              JOIN leave_types lt ON lb.leave_type_id = lt.id
//              WHERE lb.employee_id = ? AND lb.year = ? AND lb.month = ?
//              ORDER BY lt.leave_code`,
//             [req.user.emp_id, currentYear, currentMonth]
//         );

//         console.log('Query returned:', balances.length, 'records');
//         console.log('Balances:', balances);

//         res.json({
//             success: true,
//             data: balances,
//             year: currentYear,
//             month: currentMonth
//         });
//     } catch (error) {
//         console.error('Error in getLeaveBalance:', error);
//         res.status(500).json({
//             success: false,
//             message: 'Error fetching leave balance',
//             error: error.message
//         });
//     }
// };










export const getAllLeaves = async (req, res) => {
    try {
        const [leaves] = await pool.query(
            `SELECT la.*, lt.leave_name, lt.leave_code, 
                    u.name as employee_name, u.employee_id,
                    approver.name as approver_name,
                    rejector.name as rejector_name
             FROM leave_applications la
             JOIN leave_types lt ON la.leave_type_id = lt.id
             JOIN employees e ON la.employee_id = e.id
             JOIN users u ON e.user_id = u.id
             LEFT JOIN employees e_approver ON la.approved_by = e_approver.id
             LEFT JOIN users approver ON e_approver.user_id = approver.id
             LEFT JOIN employees e_rejector ON la.rejected_by = e_rejector.id
             LEFT JOIN users rejector ON e_rejector.user_id = rejector.id
             ORDER BY la.applied_date DESC`
        );

        res.json({
            success: true,
            data: leaves
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching leaves',
            error: error.message
        });
    }
};


export const creditMonthlyLeaves = async (req, res) => {
    try {
        const result = await creditMonthlyLeavesForAll();

        if (result.success) {
            res.json({
                success: true,
                message: `Monthly leaves credited successfully! ${result.totalCredited} records created for ${result.employeesProcessed} employees.`,
                data: result
            });
        } else {
            res.status(500).json({
                success: false,
                message: 'Error crediting monthly leaves',
                error: result.error
            });
        }
    } catch (error) {
        console.error('Manual credit error:', error);
        res.status(500).json({
            success: false,
            message: 'Error crediting monthly leaves',
            error: error.message
        });
    }
};

// NEW: Get leave balance with history
export const getLeaveBalanceWithHistory = async (req, res) => {
    try {
        const currentYear = moment().year();
        const currentMonth = moment().month() + 1;
        const employee_id = req.user.emp_id;

        // Get current month balance
        const [currentBalance] = await pool.query(
            `SELECT lb.*, lt.leave_name, lt.leave_code, lt.is_carry_forward
             FROM leave_balances lb
             JOIN leave_types lt ON lb.leave_type_id = lt.id
             WHERE lb.employee_id = ? AND lb.year = ? AND lb.month = ?
             ORDER BY lt.leave_code`,
            [employee_id, currentYear, currentMonth]
        );

        // Get history for current year
        const [history] = await pool.query(
            `SELECT lb.month, lt.leave_code, lt.leave_name, 
                    lb.opening_balance, lb.carried_forward, lb.credited, lb.used, lb.balance
             FROM leave_balances lb
             JOIN leave_types lt ON lb.leave_type_id = lt.id
             WHERE lb.employee_id = ? AND lb.year = ?
             ORDER BY lb.month DESC, lt.leave_code`,
            [employee_id, currentYear]
        );

        res.json({
            success: true,
            current_balance: currentBalance,
            history: history,
            year: currentYear,
            month: currentMonth
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching leave balance',
            error: error.message
        });
    }
};

// NEW: Cancel leave (if status is pending)
// NEW: Cancel leave (if status is pending) OR Revoke (if approved)
export const cancelLeave = async (req, res) => {
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();

        const { id } = req.params;
        const employee_id = req.user.emp_id;

        const [leaves] = await connection.query(
            `SELECT * FROM leave_applications WHERE id = ? AND employee_id = ?`,
            [id, employee_id]
        );

        if (leaves.length === 0) {
            await connection.rollback();
            return res.status(404).json({
                success: false,
                message: 'Leave application not found'
            });
        }

        const leave = leaves[0];

        // Only pending or approved leaves can be cancelled/revoked
        if (!['pending', 'approved'].includes(leave.status)) {
            await connection.rollback();
            return res.status(400).json({
                success: false,
                message: 'This leave cannot be cancelled or revoked'
            });
        }

        // Handle Approved Leave -> REVOCATION REQUEST
        if (leave.status === 'approved') {
            await connection.query(
                `UPDATE leave_applications 
                 SET status = 'revocation_pending', cancelled_at = NOW() 
                 WHERE id = ?`,
                [id]
            );

            await connection.commit();
            return res.json({
                success: true,
                message: 'Revocation request submitted. Pending approval.'
            });
        }

        // Handle Pending Leave -> DIRECT CANCELLATION
        await connection.query(
            `UPDATE leave_applications 
             SET status = 'cancelled', cancelled_at = NOW() 
             WHERE id = ?`,
            [id]
        );

        await connection.commit();

        res.json({
            success: true,
            message: 'Leave cancelled successfully'
        });
    } catch (error) {
        await connection.rollback();
        res.status(500).json({
            success: false,
            message: 'Error cancelling leave',
            error: error.message
        });
    } finally {
        connection.release();
    }
};

export const approveRevocation = async (req, res) => {
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();

        const { id } = req.params;
        const approver_id = req.user.emp_id;

        // Fetch leave details
        const [leaves] = await connection.query(
            `SELECT * FROM leave_applications WHERE id = ?`,
            [id]
        );

        if (leaves.length === 0) {
            await connection.rollback();
            return res.status(404).json({ success: false, message: 'Leave not found' });
        }

        const leave = leaves[0];

        if (leave.status !== 'revocation_pending') {
            await connection.rollback();
            return res.status(400).json({ success: false, message: 'Leave is not pending revocation' });
        }

        // Credit Balance Back
        const leaveYear = moment(leave.from_date).year();
        const leaveMonth = moment(leave.from_date).month() + 1;

        // Try updating specific month
        const [updateResult] = await connection.query(
            `UPDATE leave_balances 
             SET used = used - ?, balance = balance + ?
             WHERE employee_id = ? AND leave_type_id = ? AND year = ? AND month = ?`,
            [leave.number_of_days, leave.number_of_days, leave.employee_id, leave.leave_type_id, leaveYear, leaveMonth]
        );

        // Fallback to year-only if month record incorrect/missing
        if (updateResult.affectedRows === 0) {
            await connection.query(
                `UPDATE leave_balances 
                 SET used = used - ?, balance = balance + ?
                 WHERE employee_id = ? AND leave_type_id = ? AND year = ? AND month IS NULL`,
                [leave.number_of_days, leave.number_of_days, leave.employee_id, leave.leave_type_id, leaveYear]
            );
        }

        // Update Status to Cancelled (Revoked)
        await connection.query(
            `UPDATE leave_applications 
             SET status = 'cancelled', approved_by = ?, approved_at = NOW()
             WHERE id = ?`,
            [approver_id, id]
        );

        await connection.commit();
        res.json({ success: true, message: 'Revocation approved & balance restored' });

    } catch (error) {
        await connection.rollback();
        console.error("Approve Revocation Error:", error);
        res.status(500).json({ success: false, message: error.message });
    } finally {
        connection.release();
    }
};

export const rejectRevocation = async (req, res) => {
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();

        const { id } = req.params;

        // Fetch leave details
        const [leaves] = await connection.query(
            `SELECT * FROM leave_applications WHERE id = ?`,
            [id]
        );

        if (leaves.length === 0) {
            await connection.rollback();
            return res.status(404).json({ success: false, message: 'Leave not found' });
        }

        const leave = leaves[0];

        if (leave.status !== 'revocation_pending') {
            await connection.rollback();
            return res.status(400).json({ success: false, message: 'Leave is not pending revocation' });
        }

        // Revert status to 'approved' (so it stays as a valid leave)
        await connection.query(
            `UPDATE leave_applications SET status = 'approved' WHERE id = ?`,
            [id]
        );

        await connection.commit();
        res.json({ success: true, message: 'Revocation rejected. Leave remains Approved.' });

    } catch (error) {
        await connection.rollback();
        console.error("Reject Revocation Error:", error);
        res.status(500).json({ success: false, message: error.message });
    } finally {
        connection.release();
    }
};




export const getMyLeaves = async (req, res) => {
    try {
        const [leaves] = await pool.query(
            `SELECT la.*, 
                    lt.leave_name, 
                    lt.leave_code,
                    approver.name as approver_name,
                    rejector.name as rejector_name,
                    rm.name as reporting_manager_name
             FROM leave_applications la
             JOIN leave_types lt ON la.leave_type_id = lt.id
             JOIN employees e ON la.employee_id = e.id
             LEFT JOIN employees e_approver ON la.approved_by = e_approver.id
             LEFT JOIN users approver ON e_approver.user_id = approver.id
             LEFT JOIN employees e_rejector ON la.rejected_by = e_rejector.id
             LEFT JOIN users rejector ON e_rejector.user_id = rejector.id
             LEFT JOIN employees rme ON e.reporting_manager_id = rme.id
             LEFT JOIN users rm ON rme.user_id = rm.id
             WHERE la.employee_id = ?
             ORDER BY la.applied_date DESC`,
            [req.user.emp_id]
        );

        res.json({
            success: true,
            data: leaves
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching leaves',
            error: error.message
        });
    }
};

export const getPendingLeaves = async (req, res) => {
    try {
        const role = req.user.role_name;
        const emp_id = req.user.emp_id;
        console.log(`>>> getPendingLeaves called by [${role}] (ID: ${emp_id})`);

        let query = '';
        let params = [];

        if (role.toLowerCase() === 'hr' || role === 'superadmin') {
            query = `SELECT la.*, lt.leave_name, lt.leave_code, 
                            u.name as employee_name, u.employee_id,
                            rm.name as reporting_manager_name
                     FROM leave_applications la
                     JOIN leave_types lt ON la.leave_type_id = lt.id
                     JOIN employees e ON la.employee_id = e.id
                     JOIN users u ON e.user_id = u.id
                     LEFT JOIN employees rme ON e.reporting_manager_id = rme.id
                     LEFT JOIN users rm ON rme.user_id = rm.id
                     WHERE la.status IN ('pending', 'approved_by_manager')
                     ORDER BY la.applied_date ASC`;
        } else if (role === 'tl') {
            // TL should see:
            // 1. Employees who report to them (reporting_manager_id = TL)
            // 2. Manager role leaves (regardless of reporting manager)
            // 3. HR role leaves (regardless of reporting manager)
            // 4. IT Operation department employees (regardless of reporting manager)
            query = `SELECT la.*, lt.leave_name, lt.leave_code, 
                            u.name as employee_name, u.employee_id,
                            r.role_name, d.department_name
                     FROM leave_applications la
                     JOIN leave_types lt ON la.leave_type_id = lt.id
                     JOIN employees e ON la.employee_id = e.id
                     JOIN users u ON e.user_id = u.id
                     JOIN roles r ON e.role_id = r.id
                     LEFT JOIN departments d ON e.department_id = d.id
                     WHERE la.status = 'pending' 
                     AND TRIM(LOWER(r.role_name)) != 'intern'
                     AND (
                         e.reporting_manager_id = ? 
                         OR r.role_name IN ('manager', 'hr')
                         OR d.department_name = 'IT Operation'
                     )
                     ORDER BY la.applied_date ASC`;
            params = [emp_id];
        } else if (role === 'manager') {
            query = `SELECT la.*, lt.leave_name, lt.leave_code, 
                            u.name as employee_name, u.employee_id
                     FROM leave_applications la
                     JOIN leave_types lt ON la.leave_type_id = lt.id
                     JOIN employees e ON la.employee_id = e.id
                     JOIN roles r ON e.role_id = r.id
                     LEFT JOIN departments d ON e.department_id = d.id
                     JOIN users u ON e.user_id = u.id
                     WHERE e.reporting_manager_id = ? 
                     AND la.status = 'pending'
                     AND TRIM(LOWER(r.role_name)) != 'intern'
                     AND (d.department_name IS NULL OR d.department_name NOT IN ('Recruiter', 'Finance', 'Marketing'))
                     ORDER BY la.applied_date ASC`;
            params = [emp_id];
        } else {
            return res.json({ success: true, data: [] });
        }

        const [leaves] = await pool.query(query, params);
        console.log(`>>> Pending Leaves for [${role}]: found ${leaves.length} records. Names: ${leaves.map(l => l.employee_name).join(', ')}`);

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
// ============================================
// NEW: Get Current Leaves (Who's on leave today)
// ============================================
export const getCurrentLeaves = async (req, res) => {
    try {
        const userRole = req.user.role_name;
        const today = new Date().toISOString().split('T')[0];

        const canViewAll = ['superadmin', 'hr', 'tl'].includes(userRole);

        let query = `
            SELECT la.*, 
                   u.name as employee_name,
                   u.employee_id,
                   r.role_name as employee_role,
                   lt.leave_name,
                   lt.leave_code,
                   d.department_name
            FROM leave_applications la
            JOIN employees e ON la.employee_id = e.id
            JOIN users u ON e.user_id = u.id
            JOIN roles r ON e.role_id = r.id
            JOIN leave_types lt ON la.leave_type_id = lt.id
            LEFT JOIN departments d ON e.department_id = d.id
            WHERE la.status = 'approved'
            AND ? BETWEEN la.from_date AND la.to_date
        `;

        const params = [today];

        if (!canViewAll && userRole === 'manager') {
            query += ` AND e.reporting_manager_id = ?`;
            params.push(req.user.emp_id);
        } else if (!canViewAll) {
            query += ` AND la.employee_id = ?`;
            params.push(req.user.emp_id);
        }

        query += ` ORDER BY u.name`;

        const [leaves] = await pool.query(query, params);

        res.json({
            success: true,
            data: leaves,
            count: leaves.length,
            date: today
        });
    } catch (error) {
        console.error('Error fetching current leaves:', error);
        res.status(500).json({
            success: false,
            message: 'Error fetching current leaves',
            error: error.message
        });
    }
};

export const getUpcomingLeaves = async (req, res) => {
    try {
        const userRole = req.user.role_name;
        const today = new Date().toISOString().split('T')[0];
        const days = parseInt(req.query.days) || 30;

        const futureDate = new Date();
        futureDate.setDate(futureDate.getDate() + days);
        const futureDateStr = futureDate.toISOString().split('T')[0];

        const canViewAll = ['superadmin', 'hr', 'tl'].includes(userRole);

        let query = `
            SELECT la.*, 
                   u.name as employee_name,
                   u.employee_id,
                   r.role_name as employee_role,
                   lt.leave_name,
                   lt.leave_code
            FROM leave_applications la
            JOIN employees e ON la.employee_id = e.id
            JOIN users u ON e.user_id = u.id
            JOIN roles r ON e.role_id = r.id
            JOIN leave_types lt ON la.leave_type_id = lt.id
            WHERE la.status = 'approved'
            AND la.from_date > ?
            AND la.from_date <= ?
        `;

        const params = [today, futureDateStr];

        if (!canViewAll && userRole === 'manager') {
            query += ` AND e.reporting_manager_id = ?`;
            params.push(req.user.emp_id);
        } else if (!canViewAll) {
            query += ` AND la.employee_id = ?`;
            params.push(req.user.emp_id);
        }

        query += ` ORDER BY la.from_date ASC`;

        const [leaves] = await pool.query(query, params);

        res.json({
            success: true,
            data: leaves,
            count: leaves.length
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching upcoming leaves',
            error: error.message
        });
    }
};

export const getLeaveHistory = async (req, res) => {
    try {
        const userRole = req.user.role_name;
        const days = parseInt(req.query.days) || 90;

        const today = new Date().toISOString().split('T')[0];
        const pastDate = new Date();
        pastDate.setDate(pastDate.getDate() - days);
        const pastDateStr = pastDate.toISOString().split('T')[0];

        const canViewAll = ['superadmin', 'hr', 'tl'].includes(userRole);

        let query = `
            SELECT la.*, 
                   u.name as employee_name,
                   u.employee_id,
                   r.role_name as employee_role,
                   lt.leave_name,
                   lt.leave_code,
                   approver.name as approver_name
            FROM leave_applications la
            JOIN employees e ON la.employee_id = e.id
            JOIN users u ON e.user_id = u.id
            JOIN roles r ON e.role_id = r.id
            JOIN leave_types lt ON la.leave_type_id = lt.id
            LEFT JOIN employees e_approver ON la.approved_by = e_approver.id
            LEFT JOIN users approver ON e_approver.user_id = approver.id
            WHERE la.to_date < ?
            AND la.to_date >= ?
        `;

        const params = [today, pastDateStr];

        if (!canViewAll && userRole === 'manager') {
            query += ` AND e.reporting_manager_id = ?`;
            params.push(req.user.emp_id);
        } else if (!canViewAll) {
            query += ` AND la.employee_id = ?`;
            params.push(req.user.emp_id);
        }

        query += ` ORDER BY la.from_date DESC`;

        const [leaves] = await pool.query(query, params);

        res.json({
            success: true,
            data: leaves,
            count: leaves.length
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching leave history',
            error: error.message
        });

    }
};
