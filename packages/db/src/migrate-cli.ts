import { runMigrations } from "./migrate";

runMigrations()
  .then(() => {
    console.log("Migrations applied");
  })
  .catch((error: unknown) => {
    console.error("Migration failed:", error);
    process.exit(1);
  });
