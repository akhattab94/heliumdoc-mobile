CREATE TABLE `phoneCodes` (
	`id` int AUTO_INCREMENT NOT NULL,
	`phoneHash` varchar(64) NOT NULL,
	`codeHash` varchar(64) NOT NULL,
	`attempts` int NOT NULL DEFAULT 0,
	`expiresAt` timestamp NOT NULL,
	`usedAt` timestamp,
	CONSTRAINT `phoneCodes_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `rateEvents` (
	`id` int AUTO_INCREMENT NOT NULL,
	`keyHash` varchar(64) NOT NULL,
	`createdAt` timestamp NOT NULL,
	CONSTRAINT `rateEvents_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `userCredentials` (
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
ALTER TABLE `appointments` ADD `holdsSlot` int GENERATED ALWAYS AS ((case when `status` = 'cancelled' then null else 1 end)) VIRTUAL;--> statement-breakpoint
ALTER TABLE `appointments` ADD CONSTRAINT `appointments_one_per_slot` UNIQUE(`doctorId`,`appointmentDate`,`startTime`,`holdsSlot`);--> statement-breakpoint
CREATE INDEX `phoneCodes_phoneHash_idx` ON `phoneCodes` (`phoneHash`);--> statement-breakpoint
CREATE INDEX `rateEvents_key_idx` ON `rateEvents` (`keyHash`,`createdAt`);