import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
dotenv.config();

const pool = mysql.createPool({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'hrms_db'
});

async function findCL() {
    try {
        const [rows] = await pool.query("SELECT * FROM leave_types WHERE leave_code = 'CL'");
        if (rows.length > 0) {
            console.log("FOUND CL:", JSON.stringify(rows[0]));
        } else {
            console.log("CL NOT FOUND");
            // Check for 'Casual Leave' by name
            const [rows2] = await pool.query("SELECT * FROM leave_types WHERE leave_name LIKE '%Casual%'");
            console.log("Search by name 'Casual':", JSON.stringify(rows2));
        }
    } catch (e) {
        console.error(e);
    } finally {
        await pool.end();
    }
}
findCL();
