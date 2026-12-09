-- Creates the isolated database used by integration tests.
-- Executed only on first initialization of the Postgres volume.
CREATE DATABASE mt5_platform_test OWNER mt5;
