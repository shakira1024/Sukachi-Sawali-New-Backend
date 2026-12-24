CREATE TABLE IF NOT EXISTS contact_enquiries (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
 first_name VARCHAR(100) NOT NULL,
 last_name VARCHAR(100) NOT NULL,
 email VARCHAR(254) NOT NULL,
 phone VARCHAR(30) NOT NULL,
 message TEXT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY (id),
 KEY idx_contact_enquiries_created_at (created_at),
 KEY idx_contact_enquiries_email (email),
 KEY idx_contact_enquiries_phone (phone),
 KEY idx_contact_enquiries_name (last_name, first_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
