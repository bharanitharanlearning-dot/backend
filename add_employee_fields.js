import pool from './config/db.js';

const addEmployeeFields = async () => {
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();

        console.log('➕ Adding new employee fields...\n');

        // Define all new fields to add
        const fieldsToAdd = [
            {
                name: 'blood_group',
                definition: "VARCHAR(10) NULL COMMENT 'Blood group (A+, B+, O+, AB+, A-, B-, O-, AB-)'"
            },
            {
                name: 'permanent_address',
                definition: "TEXT NULL COMMENT 'Permanent address'"
            },
            {
                name: 'current_address',
                definition: "TEXT NULL COMMENT 'Current residential address'"
            },
            {
                name: 'aadhar_number',
                definition: "VARCHAR(12) NULL COMMENT 'Aadhar card number (12 digits)'"
            },
            {
                name: 'pan_card',
                definition: "VARCHAR(10) NULL COMMENT 'PAN card number'"
            },
            {
                name: 'bank_name',
                definition: "VARCHAR(100) NULL COMMENT 'Bank name'"
            },
            {
                name: 'bank_account_number',
                definition: "VARCHAR(20) NULL COMMENT 'Bank account number'"
            },
            {
                name: 'bank_ifsc_code',
                definition: "VARCHAR(11) NULL COMMENT 'Bank IFSC code'"
            },
            {
                name: 'bank_branch',
                definition: "VARCHAR(100) NULL COMMENT 'Bank branch name'"
            },
            {
                name: 'marital_status',
                definition: "ENUM('Single', 'Married', 'Divorced', 'Widowed') NULL COMMENT 'Marital status'"
            },
            {
                name: 'emergency_contact_name',
                definition: "VARCHAR(100) NULL COMMENT 'Emergency contact person name'"
            },
            {
                name: 'emergency_contact_number',
                definition: "VARCHAR(15) NULL COMMENT 'Emergency contact phone number'"
            },
            {
                name: 'emergency_contact_relation',
                definition: "VARCHAR(50) NULL COMMENT 'Relationship with emergency contact'"
            }
        ];

        let addedCount = 0;
        let skippedCount = 0;

        for (const field of fieldsToAdd) {
            try {
                // Check if column already exists
                const [columns] = await connection.query(
                    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS 
                     WHERE TABLE_SCHEMA = DATABASE() 
                     AND TABLE_NAME = 'employees' 
                     AND COLUMN_NAME = ?`,
                    [field.name]
                );

                if (columns.length > 0) {
                    console.log(`⏭️  Field "${field.name}" already exists, skipping...`);
                    skippedCount++;
                } else {
                    // Add the column
                    await connection.query(
                        `ALTER TABLE employees ADD COLUMN ${field.name} ${field.definition}`
                    );
                    console.log(`✅ Added field: ${field.name}`);
                    addedCount++;
                }
            } catch (error) {
                console.error(`❌ Error adding field "${field.name}":`, error.message);
            }
        }

        await connection.commit();

        console.log('\n📊 Summary:');
        console.log(`   ✅ Added: ${addedCount} fields`);
        console.log(`   ⏭️  Skipped: ${skippedCount} fields (already exist)`);
        console.log(`   📝 Total: ${fieldsToAdd.length} fields processed`);

        // Show updated table structure
        console.log('\n📋 Updated Employee Table Structure:');
        const [allColumns] = await connection.query('DESCRIBE employees');
        allColumns.forEach(col => {
            console.log(`   ${col.Field.padEnd(30)} | ${col.Type}`);
        });

    } catch (error) {
        await connection.rollback();
        console.error('❌ Error:', error);
    } finally {
        connection.release();
        process.exit();
    }
};

addEmployeeFields();
