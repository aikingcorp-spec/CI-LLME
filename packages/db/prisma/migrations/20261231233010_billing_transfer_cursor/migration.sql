CREATE TABLE "billing_transfer_cursors" (
  "key" TEXT PRIMARY KEY,
  "since" TIMESTAMP(3) NOT NULL,
  "cursor" TEXT
);
