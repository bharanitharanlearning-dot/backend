import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
dotenv.config();

const pool = mysql.createPool({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'hrms_db'
});

async function checkColumns() {
    try {
        const [empCols] = await pool.query("DESCRIBE employees");
        console.log("EMPLOYEES TABLE:", JSON.stringify(empCols, null, 2));

        const [userCols] = await pool.query("DESCRIBE users");
        console.log("USERS TABLE:", JSON.stringify(userCols, null, 2));
    } catch (e) {
        console.error(e);
    } finally {
        await pool.end();
    }
}
checkColumns();
