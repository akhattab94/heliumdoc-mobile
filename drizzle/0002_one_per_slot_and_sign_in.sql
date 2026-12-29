CREATE TABLE IF NOT EXISTS `phoneCodes` (
	`id` int AUTO_INCREMENT NOT NULL,
	`phoneHash` varchar(64) NOT NULL,
	`codeHash` varchar(64) NOT NULL,
	`attempts` int NOT NULL DEFAULT 0,
	`expiresAt` timestamp NOT NULL,
	`usedAt` timestamp,
	CONSTRAINT `phoneCodes_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `rateEvents` (
	`id` int AUTO_INCREMENT NOT NULL,
	`keyHash` varchar(64) NOT NULL,
	`createdAt` timestamp NOT NULL,
	CONSTRAINT `rateEvents_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `userCredentials` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`email` varchar(320) NOT NULL,
	`passwordHash` varchar(255) NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `userCredentials_id` PRIMARY KEY(`id`),
	CONSTRAINT `userCredentials_userId_unique` UNIQUE(`userId`),
	CONSTRAINT `userCredentials_email_unique` UNIQUE(`email`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `phoneSignInLocks` (
	`phoneHash` varchar(64) NOT NULL,
	CONSTRAINT `phoneSignInLocks_phoneHash` PRIMARY KEY(`phoneHash`)
);
--> statement-breakpoint
SET @exist := (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'phoneSignInLocks' AND COLUMN_NAME = 'phone');
--> statement-breakpoint
SET @sql := IF(@exist > 0, 'DROP TABLE `phoneSignInLocks`', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @sql;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `phoneSignInLocks` (
	`phoneHash` varchar(64) NOT NULL,
	CONSTRAINT `phoneSignInLocks_phoneHash` PRIMARY KEY(`phoneHash`)
);
--> statement-breakpoint
SET @exist := (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'appointments' AND COLUMN_NAME = 'holdsSlot');
--> statement-breakpoint
SET @sql := IF(@exist = 0, 'ALTER TABLE `appointments` ADD `holdsSlot` int GENERATED ALWAYS AS ((case when `status` = ''cancelled'' then null else 1 end)) VIRTUAL', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @sql;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
SET @exist := (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'appointments' AND INDEX_NAME = 'appointments_one_per_slot');
--> statement-breakpoint
SET @sql := IF(@exist = 0, 'ALTER TABLE `appointments` ADD CONSTRAINT `appointments_one_per_slot` UNIQUE(`doctorId`,`appointmentDate`,`startTime`,`holdsSlot`)', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @sql;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
SET @exist := (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'phoneCodes' AND INDEX_NAME = 'phoneCodes_phoneHash_idx');
--> statement-breakpoint
SET @sql := IF(@exist = 0, 'CREATE INDEX `phoneCodes_phoneHash_idx` ON `phoneCodes` (`phoneHash`)', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @sql;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
SET @exist := (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'rateEvents' AND INDEX_NAME = 'rateEvents_key_idx');
--> statement-breakpoint
SET @sql := IF(@exist = 0, 'CREATE INDEX `rateEvents_key_idx` ON `rateEvents` (`keyHash`,`createdAt`)', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @sql;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
SET @exist := (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND INDEX_NAME = 'users_email_unique');
--> statement-breakpoint
SET @sql := IF(@exist > 0, 'DROP INDEX `users_email_unique` ON `users`', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @sql;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
SET @exist := (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'emailKey');
--> statement-breakpoint
SET @sql := IF(@exist = 0, 'ALTER TABLE `users` ADD `emailKey` varchar(320) GENERATED ALWAYS AS (case when trim(`email`) = '''' then null else lower(trim(`email`)) end) VIRTUAL', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @sql;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
SET @exist := (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'emailKey' AND GENERATION_EXPRESSION LIKE '%nullif%');
--> statement-breakpoint
SET @sql := IF(@exist > 0, 'ALTER TABLE `users` DROP COLUMN `emailKey`', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @sql;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
SET @exist := (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'emailKey');
--> statement-breakpoint
SET @sql := IF(@exist = 0, 'ALTER TABLE `users` ADD `emailKey` varchar(320) GENERATED ALWAYS AS (case when trim(`email`) = '''' then null else lower(trim(`email`)) end) VIRTUAL', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @sql;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
SET @exist := (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND INDEX_NAME = 'users_emailKey_idx');
--> statement-breakpoint
SET @sql := IF(@exist = 0, 'CREATE INDEX `users_emailKey_idx` ON `users` (`emailKey`)', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @sql;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
SET @exist := (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'sessionVersion');
--> statement-breakpoint
SET @sql := IF(@exist = 0, 'ALTER TABLE `users` ADD `sessionVersion` int NOT NULL DEFAULT 0', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @sql;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `passwordResetAudits` (
	`id` int AUTO_INCREMENT NOT NULL,
	`actorUserId` int,
	`actorKind` varchar(32) NOT NULL,
	`targetUserId` int NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `passwordResetAudits_id` PRIMARY KEY(`id`)
);
