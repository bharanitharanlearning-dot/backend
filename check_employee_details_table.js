import pool from './config/db.js';

const checkEmployeeDetailsTable = async () => {
    try {
        // Check if employee_details table exists
        const [tables] = await pool.query(
            "SHOW TABLES LIKE 'employee_details'"
        );

        if (tables.length === 0) {
            console.log('❌ employee_details table does NOT exist');
            console.log('   The new fields were added to the employees table instead.');
        } else {
            console.log('✅ employee_details table exists\n');
            const [columns] = await pool.query('DESCRIBE employee_details');
            console.log('Employee Details Table Structure:');
            console.log('=================================');
            columns.forEach(col => {
                console.log(`${col.Field.padEnd(30)} | ${col.Type.padEnd(30)} | ${col.Null}`);
            });
        }

        process.exit(0);
    } catch (error) {
        console.error(error);
        process.exit(1);
    }
};

checkEmployeeDetailsTable();
