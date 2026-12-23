ALTER TABLE "infra_billing_nodes" ADD COLUMN "amount_minor" INTEGER CHECK ("amount_minor" >= 0), ADD COLUMN "currency" VARCHAR(3) NOT NULL DEFAULT 'USD' CHECK ("currency" ~ '^[A-Z]{3}$');
