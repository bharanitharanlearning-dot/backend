import mysql from 'mysql2/promise';

async function checkDatabaseTables() {
    const connection = await mysql.createConnection({
        host: 'localhost',
        user: 'root',
        password: '',
        database: 'hrms_db'
    });

    try {
        console.log('Checking HRMS Database Tables...\n');

        // Show all tables
        const [tables] = await connection.query('SHOW TABLES');

        console.log('📋 Available Tables:');
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        tables.forEach((table, index) => {
            const tableName = Object.values(table)[0];
            console.log(`${index + 1}. ${tableName}`);
        });
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

        // Check if critical tables exist
        const criticalTables = ['users', 'employees', 'roles', 'attendance', 'leave_applications'];
        console.log('🔍 Checking Critical Tables:');
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

        for (const tableName of criticalTables) {
            const exists = tables.some(t => Object.values(t)[0] === tableName);
            console.log(`${exists ? '✅' : '❌'} ${tableName}`);
        }
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

    } catch (error) {
        console.error('❌ Error:', error.message);
    } finally {
        await connection.end();
    }
}

checkDatabaseTables();
