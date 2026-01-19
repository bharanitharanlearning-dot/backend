
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
dotenv.config();

const pool = mysql.createPool({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'hrms_db',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

async function checkAdmin() {
    try {
        const [users] = await pool.query("SELECT * FROM users WHERE email = 'admin@sagous.in'");
        if (users.length === 0) {
            console.log("❌ Admin user NOT found in users table.");
            return;
        }
        const adminUser = users[0];
        console.log("✅ Admin user found:", adminUser.id, adminUser.name);

        const [employees] = await pool.query("SELECT * FROM employees WHERE user_id = ?", [adminUser.id]);
        if (employees.length === 0) {
            console.log("❌ Admin user has NO employee record.");
        } else {
            console.log("✅ Admin user has employee record:", employees[0].id);
        }

    } catch (e) {
        console.error(e);
    } finally {
        pool.end();
    }
}

checkAdmin();
