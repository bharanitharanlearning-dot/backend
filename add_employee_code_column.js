import mysql from 'mysql2/promise';

async function addEmployeeCodeColumn() {
    const connection = await mysql.createConnection({
        host: 'localhost',
        user: 'root',
        password: '',
        database: 'hrms_restored'
    });

    try {
        console.log('Adding employee_code column to employees table...\n');

        // Check if column exists
        const [columns] = await connection.query(`
            SHOW COLUMNS FROM employees LIKE 'employee_code'
        `);

        if (columns.length > 0) {
            console.log('✅ employee_code column already exists');
        } else {
            // Add employee_code column
            await connection.query(`
                ALTER TABLE employees 
                ADD COLUMN employee_code VARCHAR(50) AFTER id
            `);
            console.log('✅ Added employee_code column');
        }

        // Update employee_code for user_id = 5 to SAG2101
        await connection.query(`
            UPDATE employees 
            SET employee_code = 'SAG2101' 
            WHERE user_id = 5
        `);
        console.log('✅ Set employee_code = SAG2101 for user_id = 5');

        // Verify
        const [verify] = await connection.query(`
            SELECT id, employee_code, user_id FROM employees WHERE user_id = 5
        `);
        console.log('\nVerification:');
        console.table(verify);

        console.log('\n' + '='.repeat(60));
        console.log('✅ SUCCESS!');
        console.log('Now update the backend to use employee_code instead of id');
        console.log('='.repeat(60));

    } catch (error) {
        console.error('❌ Error:', error.message);
    } finally {
        await connection.end();
    }
}

addEmployeeCodeColumn();
