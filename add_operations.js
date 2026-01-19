import pool from './config/db.js';

const addOperations = async () => {
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();

        console.log('➕ Adding Operations department...\n');

        // Check if Operations exists
        const [existing] = await connection.query(
            'SELECT id FROM departments WHERE department_name = ?',
            ['Operations']
        );

        if (existing.length > 0) {
            console.log(`ℹ️  Department "Operations" already exists (ID: ${existing[0].id})\n`);
        } else {
            // Add Operations
            const [result] = await connection.query(
                'INSERT INTO departments (department_name, description) VALUES (?, ?)',
                ['Operations', 'Operations Department']
            );
            console.log(`✅ Added department: "Operations" (ID: ${result.insertId})\n`);
        }

        await connection.commit();
        console.log('✅ Completed!\n');

        // Show all departments
        const [allDepts] = await connection.query('SELECT * FROM departments ORDER BY department_name');
        console.log('📋 All Departments:');
        allDepts.forEach(d => console.log(`   [${d.id}] ${d.department_name}`));
        console.log(`\nTotal: ${allDepts.length} departments`);

    } catch (error) {
        await connection.rollback();
        console.error('❌ Error:', error);
    } finally {
        connection.release();
        process.exit();
    }
};

addOperations();
