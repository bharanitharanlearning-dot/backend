import mysql from 'mysql2/promise';

async function checkDatabaseTables() {
    const connection = await mysql.createConnection({
        host: 'localhost',
        user: 'root',
        password: '',
        database: 'hrms_restored'
    });

    try {
        console.log('Checking hrms_restored database...\n');

        // Show all tables
        const [tables] = await connection.query('SHOW TABLES');

        if (tables.length === 0) {
            console.log('❌ NO TABLES FOUND in hrms_restored database!');
            console.log('\nThe database exists but is EMPTY!');

            // Check if other databases exist
            const [databases] = await connection.query('SHOW DATABASES');
            console.log('\nAvailable databases:');
            databases.forEach(db => {
                console.log(`  - ${Object.values(db)[0]}`);
            });

            console.log('\n💡 SOLUTION: You need to restore the database from backup!');
        } else {
            console.log('✅ Tables found in hrms_restored:');
            tables.forEach((table, index) => {
                console.log(`${index + 1}. ${Object.values(table)[0]}`);
            });

            // Check specifically for users table
            const hasUsers = tables.some(t => Object.values(t)[0] === 'users');
            if (!hasUsers) {
                console.log('\n❌ "users" table is MISSING!');
                console.log('Database is incomplete - needs restoration.');
            }
        }

    } catch (error) {
        console.error('❌ Error:', error.message);
    } finally {
        await connection.end();
    }
}

checkDatabaseTables();
