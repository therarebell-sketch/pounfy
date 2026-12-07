// docs/kurulum.sql dosyasını parçalarından yeniden üretir: npm run kurulum:sql
import { readFileSync, writeFileSync } from "node:fs";
const dir = new URL("./", import.meta.url);
const parts = ["oda.sql", "muhur.sql", "sirket.sql"].map((f) => readFileSync(new URL(f, dir), "utf8"));
const head = [
  "-- pounfy · tek parça veritabanı kurulumu (otomatik üretilir: npm run kurulum:sql)",
  "-- Sırasıyla docs/oda.sql, docs/muhur.sql ve docs/sirket.sql dosyalarının birleşimidir.",
  "-- Boş bir Supabase projesinde SQL Editor'e yapıştırıp bir kez çalıştırın.",
  "",
].join("\n");
writeFileSync(new URL("kurulum.sql", dir), `${head}\n${parts.join("\n")}`);
