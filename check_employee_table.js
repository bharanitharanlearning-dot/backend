import pool from './config/db.js';

const checkEmployeeTable = async () => {
    try {
        const [columns] = await pool.query('DESCRIBE employees');
        console.log('Current Employee Table Structure:');
        console.log('================================');
        columns.forEach(col => {
            console.log(`${col.Field.padEnd(30)} | ${col.Type.padEnd(30)} | ${col.Null} | ${col.Key} | ${col.Default}`);
        });
        process.exit(0);
    } catch (error) {
        console.error(error);
        process.exit(1);
    }
};

checkEmployeeTable();
