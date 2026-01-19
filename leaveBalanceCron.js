import cron from 'node-cron';
import pool from '../config/db.js';
import moment from 'moment';

/**
 * Credit monthly leaves for all active employees
 * Runs on 26th of every month
 * Credits: CL=1, EL=1, WFH=2 for all roles
 */
export const creditMonthlyLeavesForAll = async () => {
    console.log('\n========================================');
    console.log('🚀 AUTO-CREDIT MONTHLY LEAVES (26th)');
    console.log('========================================');

    const startTime = Date.now();
    const currentDate = moment();
    const year = currentDate.year();
    const month = currentDate.month() + 1;

    console.log(`📅 Crediting leaves for: ${year}-${String(month).padStart(2, '0')}`);
    console.log(`⏰ Time: ${currentDate.format('YYYY-MM-DD HH:mm:ss')}`);

    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        // Get all active employees
        const [employees] = await connection.query(
            `SELECT e.id, u.name, u.employee_id, r.role_name
             FROM employees e
             JOIN users u ON e.user_id = u.id
             LEFT JOIN roles r ON e.role_id = r.id
             WHERE e.is_active = TRUE`
        );

        // Get leave types - we'll credit specific amounts regardless of max_days_per_year
        const [leaveTypes] = await connection.query(
            `SELECT id, leave_code, leave_name, is_carry_forward
             FROM leave_types 
             WHERE is_active = TRUE 
             AND leave_code IN ('EL', 'SL', 'WFH', 'CL')`
        );

        console.log(`\n👥 Active Employees: ${employees.length}`);
        console.log(`📋 Leave Types to Credit: ${leaveTypes.length}`);
        console.log('\nProcessing...\n');

        // Define credit amounts per leave type
        const creditAmounts = {
            'EL': 1,  // Earned Leave: 1 per month
            'SL': 1,  // Sick Leave: 1 per month
            'WFH': 2, // Work From Home: 2 per month
            'CL': 1   // Casual Leave: 1 per month (for Employee, Manager, TL)
        };

        const clEligibleRoles = ['employee', 'manager', 'tl'];

        let totalCredited = 0;
        let employeesProcessed = 0;

        for (const emp of employees) {
            let empCredits = 0;
            const empRole = emp.role_name ? emp.role_name.toLowerCase() : '';

            for (const leaveType of leaveTypes) {
                const leaveCode = leaveType.leave_code;
                const creditAmount = creditAmounts[leaveCode] || 0;

                // Special Rule for CL (Casual Leave) - Only for Employee, Manager, TL
                if (leaveCode === 'CL') {
                    if (!clEligibleRoles.includes(empRole)) {
                        // Skip CL for other roles (like Intern, Admin, etc if not in list)
                        // Note: If Admin needs it, add 'admin' or 'superadmin' to clEligibleRoles
                        continue;
                    }
                }

                // Check if balance already exists for this month
                const [existing] = await connection.query(
                    `SELECT id, balance FROM leave_balances 
                     WHERE employee_id = ? 
                     AND leave_type_id = ? 
                     AND year = ?
                     AND month = ?`,
                    [emp.id, leaveType.id, year, month]
                );

                if (existing.length === 0) {
                    // Get previous month's balance for carry forward
                    const prevMonth = month === 1 ? 12 : month - 1;
                    const prevYear = month === 1 ? year - 1 : year;

                    const [prevBalance] = await connection.query(
                        `SELECT balance FROM leave_balances 
                         WHERE employee_id = ? 
                         AND leave_type_id = ? 
                         AND year = ?
                         AND month = ?`,
                        [emp.id, leaveType.id, prevYear, prevMonth]
                    );

                    // Carry forward based on leave type definition
                    const carryForward = (leaveType.is_carry_forward && prevBalance.length > 0)
                        ? Math.max(0, prevBalance[0].balance)
                        : 0;

                    const totalBalance = carryForward + creditAmount;

                    // Insert new balance record
                    await connection.query(
                        `INSERT INTO leave_balances 
                         (employee_id, leave_type_id, year, month, 
                          opening_balance, carried_forward, credited, used, balance)
                         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
                        [emp.id, leaveType.id, year, month, carryForward, carryForward, creditAmount, totalBalance]
                    );

                    empCredits++;
                    totalCredited++;

                    console.log(`  ✓ ${emp.name} (${emp.employee_id}) - ${leaveType.leave_code}: +${creditAmount} (Total: ${totalBalance})`);
                } else {
                    console.log(`  ⏭️  ${emp.name} (${emp.employee_id}) - ${leaveType.leave_code}: Already credited`);
                }
            }

            if (empCredits > 0) {
                employeesProcessed++;
            }
        }

        await connection.commit();

        const duration = ((Date.now() - startTime) / 1000).toFixed(2);

        console.log('\n========================================');
        console.log('✅ AUTO-CREDIT COMPLETED');
        console.log('========================================');
        console.log(`📊 Total Credits: ${totalCredited}`);
        console.log(`👥 Employees Processed: ${employeesProcessed}/${employees.length}`);
        console.log(`⏱️  Duration: ${duration}s`);
        console.log('========================================\n');

        return {
            success: true,
            totalCredited,
            employeesProcessed,
            totalEmployees: employees.length,
            year,
            month,
            duration
        };

    } catch (error) {
        await connection.rollback();
        console.error('\n❌ ERROR IN AUTO-CREDIT:', error);
        return {
            success: false,
            error: error.message
        };
    } finally {
        connection.release();
    }
};

/**
 * Initialize cron job to run on 26th of every month at 00:01 AM IST
 */
export const startLeaveBalanceCronJob = () => {
    // Run on 26th of every month at 00:01 AM IST
    cron.schedule('1 0 26 * *', async () => {
        console.log('\n🔔 CRON JOB TRIGGERED - Monthly Leave Credit (26th)');
        await creditMonthlyLeavesForAll();
    }, {
        timezone: "Asia/Kolkata"
    });

    console.log('✅ Leave Balance Cron Job Initialized');
    console.log('📅 Scheduled to run on 26th of every month at 00:01 AM IST');
    console.log('💳 Credits: EL=1, SL=1, WFH=2, CL=1 (for Emp/Mgr/TL)');
};

export default startLeaveBalanceCronJob;