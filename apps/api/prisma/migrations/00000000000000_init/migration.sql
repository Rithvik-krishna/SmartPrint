-- CreateEnum
CREATE TYPE "StaffRole" AS ENUM ('OWNER', 'OPERATOR', 'ADMIN');
CREATE TYPE "ShopStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'SUSPENDED');
CREATE TYPE "OrderStatus" AS ENUM ('SUBMITTED', 'WAITING_IN_QUEUE', 'PROCESSING', 'PRINTING', 'READY_FOR_COLLECTION', 'COLLECTED', 'COMPLETED', 'ON_HOLD', 'FAILED', 'CANCELLED');
CREATE TYPE "PaymentStatus" AS ENUM ('UNPAID', 'PARTIALLY_PAID', 'PAID', 'REFUNDED', 'DISPUTED');
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'UPI', 'OTHER');
CREATE TYPE "ColourMode" AS ENUM ('BW', 'COLOUR');
CREATE TYPE "DuplexMode" AS ENUM ('SINGLE_SIDED', 'DOUBLE_SIDED');
CREATE TYPE "PaperSize" AS ENUM ('A4', 'A3');
CREATE TYPE "Orientation" AS ENUM ('PORTRAIT', 'LANDSCAPE');
CREATE TYPE "PrinterStatus" AS ENUM ('ONLINE_IDLE', 'PRINTING', 'BUSY', 'OFFLINE', 'ERROR', 'UNKNOWN');
CREATE TYPE "PrintJobStatus" AS ENUM ('NOT_STARTED', 'PRINTER_SELECTED', 'AWAITING_CONFIRMATION', 'SUBMITTED_TO_OS', 'SPOOLING', 'PRINTING', 'COMPLETED', 'FAILED', 'CANCELLED', 'UNKNOWN');
CREATE TYPE "CollectionStatus" AS ENUM ('PENDING', 'READY', 'COLLECTED');

CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "password_hash" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "shops" (
    "id" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "address" TEXT,
    "contact" TEXT,
    "operating_hours" JSONB,
    "pricing_config" JSONB NOT NULL,
    "supported_services" JSONB,
    "status" "ShopStatus" NOT NULL DEFAULT 'ACTIVE',
    "last_ticket_number" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "shops_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "shop_staff" (
    "id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role" "StaffRole" NOT NULL DEFAULT 'OPERATOR',
    "permissions" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "shop_staff_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "desktop_installations" (
    "id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "installation_id" TEXT NOT NULL,
    "device_name" TEXT NOT NULL,
    "platform" TEXT NOT NULL DEFAULT 'windows',
    "authentication_credentials_reference" TEXT NOT NULL,
    "last_heartbeat" TIMESTAMP(3),
    "connection_status" TEXT NOT NULL DEFAULT 'DISCONNECTED',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "desktop_installations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "printers" (
    "id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "installation_id" TEXT,
    "printer_name" TEXT NOT NULL,
    "printer_model" TEXT,
    "driver_information" TEXT,
    "capabilities" JSONB,
    "connection_type" TEXT,
    "current_status" "PrinterStatus" NOT NULL DEFAULT 'UNKNOWN',
    "last_seen_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "printers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "printer_status_history" (
    "id" TEXT NOT NULL,
    "printer_id" TEXT NOT NULL,
    "status" "PrinterStatus" NOT NULL,
    "telemetry" JSONB,
    "recorded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "printer_status_history_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "orders" (
    "id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "order_code" TEXT NOT NULL,
    "ticket_number" INTEGER NOT NULL,
    "customer_reference" TEXT,
    "subtotal" DOUBLE PRECISION NOT NULL,
    "total_amount" DOUBLE PRECISION NOT NULL,
    "order_status" "OrderStatus" NOT NULL DEFAULT 'WAITING_IN_QUEUE',
    "payment_status" "PaymentStatus" NOT NULL DEFAULT 'UNPAID',
    "queue_position" INTEGER NOT NULL,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "documents" (
    "id" TEXT NOT NULL,
    "order_id" TEXT,
    "shop_id" TEXT NOT NULL,
    "original_filename" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "page_count" INTEGER NOT NULL,
    "file_size" INTEGER NOT NULL,
    "colour_mode" "ColourMode" NOT NULL DEFAULT 'BW',
    "duplex_mode" "DuplexMode" NOT NULL DEFAULT 'SINGLE_SIDED',
    "paper_size" "PaperSize" NOT NULL DEFAULT 'A4',
    "orientation" "Orientation" NOT NULL DEFAULT 'PORTRAIT',
    "copies" INTEGER NOT NULL DEFAULT 1,
    "page_range" TEXT,
    "estimated_price" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "retention_expires_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "print_jobs" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "document_id" TEXT NOT NULL,
    "printer_id" TEXT,
    "copies" INTEGER NOT NULL DEFAULT 1,
    "page_range" TEXT,
    "colour_mode" "ColourMode" NOT NULL,
    "duplex_mode" "DuplexMode" NOT NULL,
    "paper_size" "PaperSize" NOT NULL,
    "print_status" "PrintJobStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "submitted_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "print_jobs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "payments" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "payment_method" "PaymentMethod" NOT NULL,
    "payment_status" "PaymentStatus" NOT NULL,
    "recorded_by" TEXT NOT NULL,
    "recorded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,
    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "collections" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "collection_status" "CollectionStatus" NOT NULL DEFAULT 'PENDING',
    "collection_reference" TEXT NOT NULL,
    "collected_by" TEXT,
    "collected_at" TIMESTAMP(3),
    CONSTRAINT "collections_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "activity_logs" (
    "id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "user_id" TEXT,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "activity_logs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "users_email_key" ON "users"("email");
CREATE UNIQUE INDEX "shops_slug_key" ON "shops"("slug");
CREATE UNIQUE INDEX "shop_staff_shop_id_user_id_key" ON "shop_staff"("shop_id", "user_id");
CREATE UNIQUE INDEX "desktop_installations_installation_id_key" ON "desktop_installations"("installation_id");
CREATE INDEX "printer_status_history_printer_id_recorded_at_idx" ON "printer_status_history"("printer_id", "recorded_at");
CREATE UNIQUE INDEX "orders_order_code_key" ON "orders"("order_code");
CREATE INDEX "orders_shop_id_order_status_queue_position_idx" ON "orders"("shop_id", "order_status", "queue_position");
CREATE INDEX "documents_shop_id_order_id_idx" ON "documents"("shop_id", "order_id");
CREATE UNIQUE INDEX "collections_order_id_key" ON "collections"("order_id");
CREATE INDEX "activity_logs_shop_id_created_at_idx" ON "activity_logs"("shop_id", "created_at");

ALTER TABLE "shops" ADD CONSTRAINT "shops_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "shop_staff" ADD CONSTRAINT "shop_staff_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "shop_staff" ADD CONSTRAINT "shop_staff_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "desktop_installations" ADD CONSTRAINT "desktop_installations_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "printers" ADD CONSTRAINT "printers_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "printers" ADD CONSTRAINT "printers_installation_id_fkey" FOREIGN KEY ("installation_id") REFERENCES "desktop_installations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "printer_status_history" ADD CONSTRAINT "printer_status_history_printer_id_fkey" FOREIGN KEY ("printer_id") REFERENCES "printers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "orders" ADD CONSTRAINT "orders_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "documents" ADD CONSTRAINT "documents_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "print_jobs" ADD CONSTRAINT "print_jobs_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "print_jobs" ADD CONSTRAINT "print_jobs_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "print_jobs" ADD CONSTRAINT "print_jobs_printer_id_fkey" FOREIGN KEY ("printer_id") REFERENCES "printers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "payments" ADD CONSTRAINT "payments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payments" ADD CONSTRAINT "payments_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "collections" ADD CONSTRAINT "collections_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "collections" ADD CONSTRAINT "collections_collected_by_fkey" FOREIGN KEY ("collected_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
