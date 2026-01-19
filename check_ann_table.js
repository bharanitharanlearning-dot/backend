
import pool from './config/db.js';
async function run() {
    try {
        const [cols] = await pool.query("DESCRIBE announcements");
        console.log("Table exists. Columns:", cols.map(c => c.Field));
    } catch (e) {
        console.log("Table 'announcements' does not exist (Error: " + e.message + ")");
    }
    process.exit();
}
run();
