-- AlterTable
ALTER TABLE `CommunicationEvent` ADD COLUMN `reportId` CHAR(36) NULL;

-- AlterTable
ALTER TABLE `InformationReport` ADD COLUMN `alternative` TEXT NULL,
    ADD COLUMN `deliveredAt` DATETIME(3) NULL,
    ADD COLUMN `deliveryStatus` ENUM('PENDING', 'DELIVERED', 'MISSING', 'CANCELLED') NULL,
    ADD COLUMN `recipientId` CHAR(36) NULL,
    ADD COLUMN `requestId` CHAR(36) NULL,
    ADD COLUMN `scheduledAt` DATETIME(3) NULL,
    ADD COLUMN `simulationType` ENUM('NORMAL', 'DELAYED', 'MISSING', 'CONTRADICTORY', 'UNAVAILABLE', 'INCOMPLETE') NULL,
    ADD COLUMN `source` VARCHAR(80) NULL;

-- CreateTable
CREATE TABLE `Simulation` (
    `exerciseId` CHAR(36) NOT NULL,
    `type` ENUM('NORMAL', 'DELAYED', 'MISSING', 'CONTRADICTORY', 'UNAVAILABLE', 'INCOMPLETE') NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT false,
    `active` BOOLEAN NOT NULL DEFAULT false,
    `sources` JSON NOT NULL,
    `delayMs` INTEGER UNSIGNED NOT NULL DEFAULT 0,
    `missingProbability` DOUBLE NOT NULL DEFAULT 0,
    `startsAt` DATETIME(3) NULL,
    `endsAt` DATETIME(3) NULL,
    `pausedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    CONSTRAINT `Simulation_probability` CHECK (`missingProbability` BETWEEN 0 AND 1),
    CONSTRAINT `Simulation_window` CHECK (`endsAt` > `startsAt`),
    INDEX `Simulation_enabled_active_startsAt_endsAt_idx`(`enabled`, `active`, `startsAt`, `endsAt`),
    PRIMARY KEY (`exerciseId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `CommunicationEvent_reportId_key` ON `CommunicationEvent`(`reportId`);

-- CreateIndex
CREATE INDEX `InformationReport_exerciseId_recipientId_deliveryStatus_idx` ON `InformationReport`(`exerciseId`, `recipientId`, `deliveryStatus`);

-- CreateIndex
CREATE INDEX `InformationReport_deliveryStatus_scheduledAt_idx` ON `InformationReport`(`deliveryStatus`, `scheduledAt`);

-- CreateIndex
CREATE UNIQUE INDEX `InformationReport_exerciseId_requestId_key` ON `InformationReport`(`exerciseId`, `requestId`);

-- AddForeignKey
ALTER TABLE `CommunicationEvent` ADD CONSTRAINT `CommunicationEvent_reportId_fkey` FOREIGN KEY (`reportId`) REFERENCES `InformationReport`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Simulation` ADD CONSTRAINT `Simulation_exerciseId_fkey` FOREIGN KEY (`exerciseId`) REFERENCES `Exercise`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `InformationReport` ADD CONSTRAINT `InformationReport_exerciseId_recipientId_fkey` FOREIGN KEY (`exerciseId`, `recipientId`) REFERENCES `ExerciseParticipant`(`exerciseId`, `userId`) ON DELETE RESTRICT ON UPDATE CASCADE;
