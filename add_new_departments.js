import pool from './config/db.js';

const addNewDepartments = async () => {
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();

        console.log('➕ Adding new departments...\n');

        const departmentsToAdd = [
            { name: 'Operations', description: 'Operations Department' },
            { name: 'IT and Operations', description: 'IT and Operations Department' }
        ];

        for (const dept of departmentsToAdd) {
            // Check if department already exists
            const [existing] = await connection.query(
                'SELECT id FROM departments WHERE department_name = ?',
                [dept.name]
            );

            if (existing.length > 0) {
                console.log(`ℹ️  Department "${dept.name}" already exists (ID: ${existing[0].id})\n`);
            } else {
                // Add new department
                const [result] = await connection.query(
                    'INSERT INTO departments (department_name, description) VALUES (?, ?)',
                    [dept.name, dept.description]
                );
                console.log(`✅ Added department: "${dept.name}" (ID: ${result.insertId})\n`);
            }
        }

        await connection.commit();
        console.log('✅ Department addition completed!\n');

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

addNewDepartments();
