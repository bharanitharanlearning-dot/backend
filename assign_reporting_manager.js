import pool from './config/db.js';

async function assignReportingManager() {
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();

        // 1. Find the manager
        const [managers] = await connection.query(`
            SELECT e.id, u.name, u.employee_id, r.role_name
            FROM employees e
            JOIN users u ON e.user_id = u.id
            JOIN roles r ON e.role_id = r.id
            WHERE r.role_name IN ('manager', 'Manager', 'MANAGER')
            LIMIT 1
        `);

        if (managers.length === 0) {
            console.log('❌ No manager found in the system!');
            console.log('   Please create a manager user first.');
            await connection.rollback();
            process.exit(1);
        }

        const manager = managers[0];
        console.log(`✅ Found Manager: ${manager.name} (${manager.employee_id}), ID: ${manager.id}`);

        // 2. Find your employee record
        const [employees] = await connection.query(`
            SELECT e.id, u.name, u.employee_id
            FROM employees e
            JOIN users u ON e.user_id = u.id
            WHERE u.employee_id = 'SAGIN16'
        `);

        if (employees.length === 0) {
            console.log('❌ Employee SAGIN16 not found!');
            await connection.rollback();
            process.exit(1);
        }

        const employee = employees[0];
        console.log(`✅ Found Employee: ${employee.name} (${employee.employee_id}), ID: ${employee.id}`);

        // 3. Update reporting manager
        await connection.query(`
            UPDATE employees
            SET reporting_manager_id = ?
            WHERE id = ?
        `, [manager.id, employee.id]);

        console.log(`\n✅ SUCCESS! Assigned ${manager.name} as reporting manager for ${employee.name}`);

        // 4. Verify
        const [updated] = await connection.query(`
            SELECT e.id, u.name, u.employee_id, e.reporting_manager_id,
                   rm_u.name as manager_name
            FROM employees e
            JOIN users u ON e.user_id = u.id
            LEFT JOIN employees rm_e ON e.reporting_manager_id = rm_e.id
            LEFT JOIN users rm_u ON rm_e.user_id = rm_u.id
            WHERE e.id = ?
        `, [employee.id]);

        console.log('\n=== VERIFICATION ===');
        console.log(`Employee: ${updated[0].name}`);
        console.log(`Reporting Manager ID: ${updated[0].reporting_manager_id}`);
        console.log(`Reporting Manager Name: ${updated[0].manager_name}`);

        await connection.commit();

        console.log('\n✅ Now your leave applications will show in Manager Dashboard!');
        console.log('   Refresh the Manager Dashboard to see pending leaves.');

        process.exit(0);
    } catch (error) {
        await connection.rollback();
        console.error('❌ Error:', error.message);
        console.error(error);
        process.exit(1);
    } finally {
        connection.release();
    }
}

assignReportingManager();
