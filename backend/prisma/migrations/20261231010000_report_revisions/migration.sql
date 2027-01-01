-- CreateTable
CREATE TABLE `ReportRevision` (
    `id` CHAR(36) NOT NULL,
    `reportId` CHAR(36) NOT NULL,
    `authorId` CHAR(36) NOT NULL,
    `audience` VARCHAR(48) NOT NULL,
    `version` INTEGER UNSIGNED NOT NULL,
    `fingerprint` CHAR(64) NOT NULL,
    `status` ENUM('DRAFT', 'FINAL') NOT NULL DEFAULT 'FINAL',
    `snapshot` JSON NOT NULL,
    `generatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ReportRevision_reportId_generatedAt_idx`(`reportId`, `generatedAt`),
    INDEX `ReportRevision_authorId_idx`(`authorId`),
    UNIQUE INDEX `ReportRevision_reportId_audience_version_key`(`reportId`, `audience`, `version`),
    UNIQUE INDEX `ReportRevision_reportId_audience_fingerprint_key`(`reportId`, `audience`, `fingerprint`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `ReportRevision` ADD CONSTRAINT `ReportRevision_reportId_fkey` FOREIGN KEY (`reportId`) REFERENCES `AfterActionReport`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `ReportRevision` ADD CONSTRAINT `ReportRevision_authorId_fkey` FOREIGN KEY (`authorId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
