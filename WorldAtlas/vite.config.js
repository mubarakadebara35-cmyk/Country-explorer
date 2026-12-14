import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const COUNTRIES_SOURCE =
  "https://raw.githubusercontent.com/mledoze/countries/master/countries.json";

const POPULATION_SOURCE =
  "https://api.worldbank.org/v2/country/all/indicator/SP.POP.TOTL?format=json&per_page=3000&date=2019:2024";

let cachedCountries = null;

async function loadLatestPopulation() {
  const response = await fetch(POPULATION_SOURCE);
  if (!response.ok) {
    throw new Error(`Population source responded with ${response.status}`);
  }

  const json = await response.json();
  const rows = Array.isArray(json) && Array.isArray(json[1]) ? json[1] : [];

  const latest = {};
  for (const row of rows) {
    const code = row.countryiso3code;
    if (!code || row.value == null) continue;

    const year = Number(row.date);
    if (!latest[code] || year > latest[code].year) {
      latest[code] = { value: row.value, year };
    }
  }

  return latest;
}

async function loadCountries() {
  const response = await fetch(COUNTRIES_SOURCE);
  if (!response.ok) {
    throw new Error(`Countries source responded with ${response.status}`);
  }

  const countries = await response.json();

  try {
    const population = await loadLatestPopulation();

    return countries.map((country) => ({
      ...country,
      population: population[country.cca3]?.value ?? 0,
    }));
  } catch (err) {
    console.warn("Population data unavailable:", err.message);
    return countries;
  }
}

function countriesProxy() {
  return {
    name: "countries-proxy",
    configureServer(server) {
      server.middlewares.use("/restcountries", async (req, res) => {
        try {
          if (!cachedCountries) {
            const countries = await loadCountries();
            cachedCountries = JSON.stringify(countries);
          }

          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json");
          res.end(cachedCountries);
        } catch (err) {
          res.statusCode = 502;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: err.message }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), countriesProxy()],
});
