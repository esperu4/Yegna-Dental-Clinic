CREATE TABLE `joins` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`code_hash` text NOT NULL,
	`secret_hash` text,
	`device` text,
	`used_at` integer,
	`approved_at` integer,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `joins_user_id_unique` ON `joins` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `joins_code_hash_unique` ON `joins` (`code_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `joins_secret_hash_unique` ON `joins` (`secret_hash`);--> statement-breakpoint
CREATE TABLE `recovery_codes` (
	`user_id` text PRIMARY KEY NOT NULL,
	`code_hash` text NOT NULL,
	`code_salt` text NOT NULL,
	`created_at` integer NOT NULL,
	`written_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
