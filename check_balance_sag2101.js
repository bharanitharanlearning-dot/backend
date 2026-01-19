import pool from './config/db.js';

const check = async () => {
    const connection = await pool.getConnection();
    try {
        console.log('🔍 Checking for Gokulakrishnan...');

        // 1. Find User/Employee
        const [users] = await connection.query('SELECT * FROM users WHERE name LIKE "%Gokul%"');
        if (users.length === 0) {
            console.log('❌ No user found matching "Gokul"');
            // Try looking for anyone with leaves
            const [any] = await connection.query('SELECT * FROM leave_balances LIMIT 5');
            console.log('Sample Balances in DB:', any);
            process.exit(0);
        }

        const user = users[0];
        console.log(`👤 User: ${user.name} (ID: ${user.id}, EmpCode: ${user.employee_id})`);

        const [emp] = await connection.query('SELECT * FROM employees WHERE user_id = ?', [user.id]);
        if (emp.length === 0) {
            console.log('❌ No Employee record for this user!');
            process.exit(0);
        }

        const employeeId = emp[0].id;
        console.log(`👔 Employee ID (PK): ${employeeId}`);

        // 2. Check Balance
        const [balances] = await connection.query(
            `SELECT lb.*, lt.leave_code 
             FROM leave_balances lb
             JOIN leave_types lt ON lb.leave_type_id = lt.id
             WHERE lb.employee_id = ?`,
            [employeeId]
        );

        console.log('\n💰 Balances for this Employee:');
        console.table(balances);

        if (balances.length === 0) {
            console.log('⚠️  Balance is EMPTY. Fix needed.');
        }

    } catch (error) {
        console.error(error);
    } finally {
        connection.release();
        process.exit(0);
    }
};

check();
