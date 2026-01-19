import pool from '../config/db.js';

/**
 * Leave Approval Flow Helper
 * 
 * Rules:
 * 1. Developer Department + Employee Role -> 1st: Manager, 2nd: HR
 * 2. Recruiter/Finance Department + Employee Role -> HR only
 * 3. HR/Manager/IT Operations -> TL approves
 * 4. TL -> Superadmin approves
 */

/**
 * Get approval workflow for a leave application
 * @param {number} employeeId - Employee ID from employees table
 * @returns {Object} - { requiresTwoLevels, firstApprover, secondApprover }
 */
export const getApprovalWorkflow = async (employeeId) => {
    try {
        const [employee] = await pool.query(`
            SELECT 
                e.id,
                e.role_id,
                e.department_id,
                e.reporting_manager_id,
                r.role_name,
                d.department_name
            FROM employees e
            LEFT JOIN roles r ON e.role_id = r.id
            LEFT JOIN departments d ON e.department_id = d.id
            WHERE e.id = ?
        `, [employeeId]);

        if (employee.length === 0) {
            throw new Error('Employee not found');
        }

        const emp = employee[0];
        const roleName = emp.role_name?.toLowerCase();
        const deptName = emp.department_name?.toLowerCase();

        let workflow = {
            requiresTwoLevels: false,
            firstApproverRole: null,
            secondApproverRole: null,
            firstApproverId: null,
            secondApproverId: null
        };

        // Rule 1: Developer Department + Employee Role
        if (deptName === 'developer' && roleName === 'employee') {
            workflow.requiresTwoLevels = true;
            workflow.firstApproverRole = 'manager';
            workflow.secondApproverRole = 'hr';

            // First approver is the reporting manager
            if (emp.reporting_manager_id) {
                workflow.firstApproverId = emp.reporting_manager_id;
            }

            // Second approver is any HR
            const [hrUsers] = await pool.query(`
                SELECT e.id FROM employees e
                JOIN roles r ON e.role_id = r.id
                WHERE r.role_name = 'hr' AND e.is_active = TRUE
                LIMIT 1
            `);
            if (hrUsers.length > 0) {
                workflow.secondApproverId = hrUsers[0].id;
            }
        }
        // Rule 2: Recruiter/Finance/Marketing Department + Employee Role OR Intern Role
        else if (
            ((deptName === 'recruiter' || deptName === 'finance' || deptName === 'marketing' || deptName === 'staffing') && roleName === 'employee') ||
            roleName === 'intern'
        ) {
            workflow.requiresTwoLevels = false;
            workflow.firstApproverRole = 'hr';

            // Get any HR user
            const [hrUsers] = await pool.query(`
                SELECT e.id FROM employees e
                JOIN roles r ON e.role_id = r.id
                WHERE r.role_name = 'hr' AND e.is_active = TRUE
                LIMIT 1
            `);
            if (hrUsers.length > 0) {
                workflow.firstApproverId = hrUsers[0].id;
            }
        }
        // Rule 3: HR/Manager/IT Operations -> TL approves
        else if (roleName === 'hr' || roleName === 'manager' || deptName === 'it operations') {
            workflow.requiresTwoLevels = false;
            workflow.firstApproverRole = 'tl';

            // Get any TL user
            const [tlUsers] = await pool.query(`
                SELECT e.id FROM employees e
                JOIN roles r ON e.role_id = r.id
                WHERE r.role_name = 'tl' AND e.is_active = TRUE
                LIMIT 1
            `);
            if (tlUsers.length > 0) {
                workflow.firstApproverId = tlUsers[0].id;
            }
        }
        // Rule 4: TL -> Superadmin approves
        else if (roleName === 'tl') {
            workflow.requiresTwoLevels = false;
            workflow.firstApproverRole = 'superadmin';

            // Get superadmin
            const [superadminUsers] = await pool.query(`
                SELECT e.id FROM employees e
                JOIN roles r ON e.role_id = r.id
                WHERE r.role_name = 'superadmin' AND e.is_active = TRUE
                LIMIT 1
            `);
            if (superadminUsers.length > 0) {
                workflow.firstApproverId = superadminUsers[0].id;
            }
        }
        // Default: Use reporting manager if available
        else {
            workflow.requiresTwoLevels = false;
            workflow.firstApproverRole = 'manager';
            if (emp.reporting_manager_id) {
                workflow.firstApproverId = emp.reporting_manager_id;
            }
        }

        return workflow;
    } catch (error) {
        console.error('Error getting approval workflow:', error);
        throw error;
    }
};

/**
 * Check if user can approve a leave at current level
 * @param {number} leaveId - Leave application ID
 * @param {number} approverId - Employee ID of approver
 * @param {string} approverRole - Role name of approver
 * @returns {Object} - { canApprove, level, message }
 */
export const canApproveLeave = async (leaveId, approverId, approverRole) => {
    try {
        const [leaves] = await pool.query(`
            SELECT 
                la.*,
                e.role_id,
                e.department_id,
                e.reporting_manager_id,
                r.role_name,
                d.department_name
            FROM leave_applications la
            JOIN employees e ON la.employee_id = e.id
            LEFT JOIN roles r ON e.role_id = r.id
            LEFT JOIN departments d ON e.department_id = d.id
            WHERE la.id = ?
        `, [leaveId]);

        if (leaves.length === 0) {
            return { canApprove: false, level: 0, message: 'Leave not found' };
        }

        const leave = leaves[0];

        if (leave.status !== 'pending') {
            return { canApprove: false, level: 0, message: 'Leave already processed' };
        }

        const workflow = await getApprovalWorkflow(leave.employee_id);
        const currentLevel = leave.current_approval_level || 1;
        const approverRoleLower = approverRole?.toLowerCase();

        console.log('🛡️ Permission Check:', {
            leaveId,
            approverId,
            role: approverRoleLower,
            currentLevel,
            workflow: {
                first: workflow.firstApproverRole,
                second: workflow.secondApproverRole,
                requiresTwo: workflow.requiresTwoLevels
            }
        });

        // Superadmin can approve anything
        if (approverRoleLower === 'superadmin') {
            return { canApprove: true, level: currentLevel, message: 'Superadmin override' };
        }

        // Check if this is the right level
        if (currentLevel === 1) {
            // First level approval
            if (workflow.firstApproverRole === approverRoleLower) {
                return { canApprove: true, level: 1, message: 'First level approval' };
            }
            // Also allow if they are the reporting manager
            if (leave.reporting_manager_id === approverId) {
                return { canApprove: true, level: 1, message: 'Reporting manager approval' };
            }
        } else if (currentLevel === 2) {
            // Second level approval
            if (workflow.secondApproverRole === approverRoleLower) {
                return { canApprove: true, level: 2, message: 'Second level approval' };
            }
        }

        return {
            canApprove: false,
            level: 0,
            message: `Not authorized to approve at level ${currentLevel}. Required role: ${currentLevel === 1 ? workflow.firstApproverRole : workflow.secondApproverRole}`
        };
    } catch (error) {
        console.error('Error checking approval permission:', error);
        throw error;
    }
};

/**
 * Get pending leaves for an approver
 * @param {number} approverId - Employee ID of approver
 * @param {string} approverRole - Role name of approver
 * @returns {Array} - List of pending leaves
 */
export const getPendingLeavesForApprover = async (approverId, approverRole) => {
    try {
        const approverRoleLower = approverRole?.toLowerCase();

        // Superadmin sees all pending leaves
        if (approverRoleLower === 'superadmin') {
            const [leaves] = await pool.query(`
                SELECT 
                    la.*,
                    u.name as employee_name,
                    u.employee_id as employee_code,
                    lt.leave_name,
                    r.role_name,
                    d.department_name
                FROM leave_applications la
                JOIN employees e ON la.employee_id = e.id
                JOIN users u ON e.user_id = u.id
                JOIN leave_types lt ON la.leave_type_id = lt.id
                LEFT JOIN roles r ON e.role_id = r.id
                LEFT JOIN departments d ON e.department_id = d.id
                WHERE la.status IN ('pending', 'revocation_pending')
                ORDER BY la.applied_date DESC
            `);
            return leaves;
        }

        // Get all pending leaves (including revocation requests)
        const [allPendingLeaves] = await pool.query(`
            SELECT 
                la.*,
                u.name as employee_name,
                u.employee_id as employee_code,
                lt.leave_name,
                e.role_id,
                e.department_id,
                e.reporting_manager_id,
                r.role_name,
                d.department_name
            FROM leave_applications la
            JOIN employees e ON la.employee_id = e.id
            JOIN users u ON e.user_id = u.id
            JOIN leave_types lt ON la.leave_type_id = lt.id
            LEFT JOIN roles r ON e.role_id = r.id
            LEFT JOIN departments d ON e.department_id = d.id
            WHERE la.status IN ('pending', 'revocation_pending')
            ORDER BY la.applied_date DESC
        `);

        // Filter based on approval workflow
        const filteredLeaves = [];

        // For Manager role, get their department first
        let managerDepartmentId = null;
        if (approverRoleLower === 'manager') {
            const [managerInfo] = await pool.query(`
                SELECT department_id FROM employees WHERE id = ?
            `, [approverId]);
            if (managerInfo.length > 0) {
                managerDepartmentId = managerInfo[0].department_id;
            }
        }

        for (const leave of allPendingLeaves) {
            const workflow = await getApprovalWorkflow(leave.employee_id);
            const currentLevel = leave.current_approval_level || 1;

            // Check if this approver should see this leave
            if (currentLevel === 1) {
                // First level - check if approver matches first approver role or is reporting manager
                let canSee = false;

                if (workflow.firstApproverRole === approverRoleLower) {
                    // For Manager role, also check department match
                    if (approverRoleLower === 'manager' && managerDepartmentId) {
                        canSee = leave.department_id === managerDepartmentId;
                    } else {
                        canSee = true;
                    }
                } else if (leave.reporting_manager_id === approverId) {
                    canSee = true;
                }

                if (canSee) {
                    filteredLeaves.push(leave);
                }
            } else if (currentLevel === 2) {
                // Second level - check if approver matches second approver role
                if (workflow.secondApproverRole === approverRoleLower) {
                    filteredLeaves.push(leave);
                }
            }
        }

        return filteredLeaves;
    } catch (error) {
        console.error('Error getting pending leaves:', error);
        throw error;
    }
};
