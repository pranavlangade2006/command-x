-- AlterTable
ALTER TABLE `Team` ADD COLUMN `instructorId` CHAR(36) NULL,
    ADD COLUMN `ownerId` CHAR(36) NULL;

-- AlterTable
ALTER TABLE `TeamMember` ADD COLUMN `leftAt` DATETIME(3) NULL;

-- AlterTable
ALTER TABLE `Scenario` ADD COLUMN `capacity` SMALLINT UNSIGNED NOT NULL DEFAULT 12,
    ADD COLUMN `environment` TEXT NULL,
    ADD COLUMN `informationSources` JSON NULL,
    ADD COLUMN `learningObjectives` JSON NULL;

-- AlterTable
ALTER TABLE `Exercise` ADD COLUMN `cancelledAt` DATETIME(3) NULL,
    ADD COLUMN `joinCode` CHAR(24) NULL,
    ADD COLUMN `requestKey` CHAR(64) NULL,
    ADD COLUMN `scenarioSnapshot` JSON NULL,
    ADD COLUMN `version` INTEGER UNSIGNED NOT NULL DEFAULT 1,
    MODIFY `status` ENUM('SCHEDULED', 'ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED', 'DRAFT') NOT NULL DEFAULT 'SCHEDULED';

-- AlterTable
ALTER TABLE `ExerciseParticipant` ADD COLUMN `joinedAt` DATETIME(3) NULL,
    ADD COLUMN `leftAt` DATETIME(3) NULL;

-- AlterTable
ALTER TABLE `ExerciseEvent` ADD COLUMN `sequence` INTEGER UNSIGNED NULL;

-- CreateTable
CREATE TABLE `TeamInvitation` (
    `id` CHAR(36) NOT NULL,
    `teamId` CHAR(36) NOT NULL,
    `issuerId` CHAR(36) NOT NULL,
    `codeHash` CHAR(64) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `usedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `TeamInvitation_codeHash_key`(`codeHash`),
    INDEX `TeamInvitation_teamId_expiresAt_idx`(`teamId`, `expiresAt`),
    INDEX `TeamInvitation_issuerId_idx`(`issuerId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ExerciseTeam` (
    `exerciseId` CHAR(36) NOT NULL,
    `teamId` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ExerciseTeam_teamId_idx`(`teamId`),
    PRIMARY KEY (`exerciseId`, `teamId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `Team_ownerId_status_idx` ON `Team`(`ownerId`, `status`);

-- CreateIndex
CREATE INDEX `Team_instructorId_status_idx` ON `Team`(`instructorId`, `status`);

-- CreateIndex
CREATE UNIQUE INDEX `Exercise_joinCode_key` ON `Exercise`(`joinCode`);

-- CreateIndex
CREATE UNIQUE INDEX `Exercise_requestKey_key` ON `Exercise`(`requestKey`);

-- CreateIndex
CREATE UNIQUE INDEX `ExerciseEvent_exerciseId_sequence_key` ON `ExerciseEvent`(`exerciseId`, `sequence`);

-- AddForeignKey
ALTER TABLE `Team` ADD CONSTRAINT `Team_ownerId_fkey` FOREIGN KEY (`ownerId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Team` ADD CONSTRAINT `Team_instructorId_fkey` FOREIGN KEY (`instructorId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `TeamInvitation` ADD CONSTRAINT `TeamInvitation_teamId_fkey` FOREIGN KEY (`teamId`) REFERENCES `Team`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `TeamInvitation` ADD CONSTRAINT `TeamInvitation_issuerId_fkey` FOREIGN KEY (`issuerId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ExerciseTeam` ADD CONSTRAINT `ExerciseTeam_exerciseId_fkey` FOREIGN KEY (`exerciseId`) REFERENCES `Exercise`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ExerciseTeam` ADD CONSTRAINT `ExerciseTeam_teamId_fkey` FOREIGN KEY (`teamId`) REFERENCES `Team`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
-- Only populate new columns. Keep legacy status values and all prior exercise data.
ALTER TABLE `Scenario` ADD CONSTRAINT `Scenario_capacity` CHECK (`capacity` BETWEEN 1 AND 500);
ALTER TABLE `TeamInvitation` ADD CONSTRAINT `Invitation_deadline` CHECK (`expiresAt` > `createdAt`);
UPDATE `Exercise` e JOIN `Scenario` s ON s.id = e.scenarioId
SET e.scenarioSnapshot = JSON_OBJECT(
  'id', s.id, 'code', s.code, 'title', s.name, 'description', s.description,
  'domain', s.domain, 'difficulty', s.difficulty, 'durationMinutes', s.durationMinutes,
  'capacity', s.capacity, 'learningObjectives', JSON_ARRAY(), 'informationSources', JSON_ARRAY(),
  'environment', '', 'authorId', s.authorId
) WHERE e.scenarioSnapshot IS NULL;
