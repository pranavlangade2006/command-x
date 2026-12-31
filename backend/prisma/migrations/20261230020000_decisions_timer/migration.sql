-- AlterTable
ALTER TABLE `Exercise` ADD COLUMN `deadlineAt` DATETIME(3) NULL,
    ADD COLUMN `durationSeconds` INTEGER UNSIGNED NULL,
    ADD COLUMN `remainingMs` INTEGER UNSIGNED NULL,
    ADD CONSTRAINT `Exercise_duration` CHECK (`durationSeconds` BETWEEN 1 AND 86400),
    ADD CONSTRAINT `Exercise_remaining` CHECK (`remainingMs` <= `durationSeconds` * 1000);

-- AlterTable
ALTER TABLE `Decision` ADD COLUMN `confidence` TINYINT UNSIGNED NULL,
    ADD COLUMN `elapsedMs` INTEGER UNSIGNED NULL,
    ADD COLUMN `ordinal` INTEGER UNSIGNED NULL,
    ADD COLUMN `reports` JSON NULL,
    ADD COLUMN `requestId` CHAR(36) NULL,
    ADD COLUMN `teamId` CHAR(36) NULL,
    ADD CONSTRAINT `Decision_confidence` CHECK (`confidence` <= 100);

-- CreateIndex
CREATE INDEX `Exercise_status_deadlineAt_idx` ON `Exercise`(`status`, `deadlineAt`);

-- CreateIndex
CREATE INDEX `Decision_teamId_userId_idx` ON `Decision`(`teamId`, `userId`);

-- CreateIndex
CREATE INDEX `Decision_exerciseId_teamId_decidedAt_idx` ON `Decision`(`exerciseId`, `teamId`, `decidedAt`);

-- CreateIndex
CREATE UNIQUE INDEX `Decision_exerciseId_userId_requestId_key` ON `Decision`(`exerciseId`, `userId`, `requestId`);

-- CreateIndex
CREATE UNIQUE INDEX `Decision_exerciseId_userId_ordinal_key` ON `Decision`(`exerciseId`, `userId`, `ordinal`);

-- AddForeignKey
ALTER TABLE `Decision` ADD CONSTRAINT `Decision_teamId_userId_fkey` FOREIGN KEY (`teamId`, `userId`) REFERENCES `TeamMember`(`teamId`, `userId`) ON DELETE RESTRICT ON UPDATE CASCADE;
