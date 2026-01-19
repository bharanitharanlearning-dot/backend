
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
dotenv.config();

const dbConfig = {
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
};

async function getDatadir() {
    try {
        const connection = await mysql.createConnection(dbConfig);
        const [rows] = await connection.query("SHOW VARIABLES LIKE 'datadir'");
        console.log('📂 MySQL Data Directory:', rows.find(r => r.Variable_name === 'datadir').Value);
        await connection.end();
    } catch (error) {
        console.error('❌ Error:', error.message);
    }
}

getDatadir();
