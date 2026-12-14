import { useEffect, useMemo, useRef, useState } from "react";
import "./App.css";

const COUNTRIES_URL = "/restcountries/all";

const STATES_API = "https://countriesnow.space/api/v0.1/countries/states/q";

const WIKI_API = "https://en.wikipedia.org/w/api.php";

const regions = [
  "All regions",
  "Africa",
  "Americas",
  "Asia",
  "Europe",
  "Oceania",
  "Antarctic",
];

const numberFormat = (value) =>
  new Intl.NumberFormat("en-US").format(Number(value) || 0);

const getFlag = (country) => {
  if (country?.flags?.svg) return country.flags.svg;
  if (country?.flags?.png) return country.flags.png;
  if (country?.cca2) {
    return `https://flagcdn.com/w320/${country.cca2.toLowerCase()}.png`;
  }
  return "";
};

const getCommonName = (country) => country?.name?.common || "Unknown";

const getOfficialName = (country) =>
  country?.name?.official || country?.name?.common || "Unknown";

const heroBackground = (photo) => ({
  background: photo
    ? `linear-gradient(90deg, rgba(6,24,15,.94), rgba(6,24,15,.55) 62%, rgba(6,24,15,.15)), linear-gradient(0deg, rgba(6,24,15,.7), transparent 45%), url("${photo}") center / cover no-repeat`
    : "linear-gradient(135deg, #17463a 0%, #0a2118 60%, #06180f 100%)",
});

function toArray(value) {
  if (Array.isArray(value)) return value;
  if (value === undefined || value === null || value === "") return [];
  return [value];
}

function normalizeCountry(raw) {
  const population = Number(
    raw.population ?? raw.pop ?? raw.populationCount ?? 0
  );

  const area = Number(raw.area ?? raw.size ?? 0);

  const name =
    typeof raw.name === "string"
      ? { common: raw.name, official: raw.name }
      : {
          common: raw.name?.common || raw.cca3 || "Unknown",
          official: raw.name?.official || raw.name?.common || "Unknown",
        };

  return {
    ...raw,
    name,
    cca2: raw.cca2 || "",
    cca3: raw.cca3 || name.common,
    capital: toArray(raw.capital),
    continents: toArray(raw.continents),
    borders: toArray(raw.borders),
    population,
    area,
    region: raw.region || "",
    subregion: raw.subregion || "",
    currencies: raw.currencies || {},
    languages: raw.languages || {},
  };
}

function mapsSearch(place, type = "restaurants") {
  return `https://www.google.com/maps/search/${encodeURIComponent(
    `${type} in ${place}`
  )}`;
}

async function fetchCountries() {
  const response = await fetch(COUNTRIES_URL);

  if (!response.ok) {
    throw new Error(`Country API responded with ${response.status}`);
  }

  const data = await response.json();

  if (!Array.isArray(data) || data.length === 0) {
    throw new Error("Country API returned no country list");
  }

  if (import.meta.env.DEV) {
    console.log("[countries] sample raw record:", data[0]);
  }

  return data.map(normalizeCountry);
}

/* Looks up a photo of a place on Wikipedia. Returns "" if none is found. */
async function fetchPhoto(name) {
  for (const candidate of [name, `${name} (country)`]) {
    try {
      const response = await fetch(
        `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
          candidate
        )}`
      );
      if (!response.ok) continue;

      const json = await response.json();
      if (json.type === "disambiguation") continue;

      const src = json.originalimage?.source || json.thumbnail?.source;
      if (src) return src;
    } catch {
      // Try the next candidate.
    }
  }
  return "";
}

async function wikiSearch(searchTerm, limit = 5) {
  const params = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: searchTerm,
    gsrlimit: String(limit),
    prop: "pageimages|extracts",
    piprop: "thumbnail",
    pithumbsize: "650",
    exintro: "1",
    explaintext: "1",
    exchars: "450",
    format: "json",
    origin: "*",
  });

  const response = await fetch(`${WIKI_API}?${params}`);

  if (!response.ok) {
    throw new Error("Information could not be loaded.");
  }

  const data = await response.json();

  return Object.values(data.query?.pages || {})
    .sort((a, b) => a.index - b.index)
    .map((page) => ({
      title: page.title,
      description:
        page.extract || "Explore this topic to discover more information.",
      image: page.thumbnail?.source || "",
      url: `https://en.wikipedia.org/?curid=${page.pageid}`,
    }));
}

function App() {
  const [countries, setCountries] = useState([]);
  const [search, setSearch] = useState("");
  const [region, setRegion] = useState("All regions");
  const [selectedCountry, setSelectedCountry] = useState(null);
  const [states, setStates] = useState([]);
  const [selectedState, setSelectedState] = useState(null);
  const [stateSearch, setStateSearch] = useState("");
  const [sections, setSections] = useState({});
  const [countryPhoto, setCountryPhoto] = useState("");
  const [statePhoto, setStatePhoto] = useState("");
  const [loading, setLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);
  const [stateLoading, setStateLoading] = useState(false);
  const [error, setError] = useState("");
  const [profileError, setProfileError] = useState("");
  const [activeTab, setActiveTab] = useState("overview");
  const [favorites, setFavorites] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("worldatlas-favorites")) || [];
    } catch {
      return [];
    }
  });
  const [showFavorites, setShowFavorites] = useState(false);

  const photoRequest = useRef(0);

  useEffect(() => {
    const loadCountries = async () => {
      try {
        setLoading(true);
        setError("");

        const data = await fetchCountries();

        setCountries(
          data.sort((a, b) =>
            getCommonName(a).localeCompare(getCommonName(b))
          )
        );
      } catch (err) {
        console.error("Failed to load countries:", err.message);
        setError(
          "We couldn't load the country directory. Check your internet connection and try again."
        );
      } finally {
        setLoading(false);
      }
    };

    loadCountries();
  }, []);

  useEffect(() => {
    localStorage.setItem("worldatlas-favorites", JSON.stringify(favorites));
  }, [favorites]);

  const filteredCountries = useMemo(() => {
    const query = search.toLowerCase();

    return countries.filter((country) => {
      const matchesSearch =
        getCommonName(country).toLowerCase().includes(query) ||
        country.capital.some((capital) =>
          capital.toLowerCase().includes(query)
        );

      const matchesRegion =
        region === "All regions" || country.region === region;

      const matchesFavorites = !showFavorites || favorites.includes(country.cca3);

      return matchesSearch && matchesRegion && matchesFavorites;
    });
  }, [countries, search, region, favorites, showFavorites]);

  const filteredStates = useMemo(() => {
    return states.filter((state) =>
      state.name.toLowerCase().includes(stateSearch.toLowerCase())
    );
  }, [states, stateSearch]);

  const getCurrency = (country) => {
    const list = Object.values(country.currencies || {});
    if (!list.length) return "Not available";

    return list
      .map((currency) => `${currency.name} (${currency.symbol || ""})`)
      .join(", ");
  };

  const getLanguages = (country) => {
    const list = Object.values(country.languages || {});
    if (!list.length) return "Not available";

    return list.join(", ");
  };

  const getNeighbours = (country) => {
    return countries.filter((item) => country.borders.includes(item.cca3));
  };

  const toggleFavorite = (code) => {
    setFavorites((current) =>
      current.includes(code)
        ? current.filter((item) => item !== code)
        : [...current, code]
    );
  };

  const fetchProfileContent = async (country) => {
    setProfileLoading(true);
    setProfileError("");
    setSections({});

    const name = getCommonName(country);

    try {
      const results = await Promise.allSettled([
        wikiSearch(`tourist attractions landmarks in ${name}`),
        wikiSearch(`famous people notable people from ${name}`),
        wikiSearch(`food cuisine famous dishes in ${name}`),
      ]);

      setSections({
        attractions: results[0].status === "fulfilled" ? results[0].value : [],
        people: results[1].status === "fulfilled" ? results[1].value : [],
        food: results[2].status === "fulfilled" ? results[2].value : [],
      });

      if (results.every((result) => result.status === "rejected")) {
        setProfileError(
          "Additional discovery information is unavailable right now."
        );
      }
    } finally {
      setProfileLoading(false);
    }
  };

  const loadCountryPhoto = (country) => {
    const id = ++photoRequest.current;
    setCountryPhoto("");
    fetchPhoto(getCommonName(country)).then((src) => {
      if (id === photoRequest.current) setCountryPhoto(src);
    });
  };

  const openCountry = async (country) => {
    setSelectedCountry(country);
    setSelectedState(null);
    setStates([]);
    setStateSearch("");
    setActiveTab("overview");
    setSections({});
    setStatePhoto("");
    loadCountryPhoto(country);
    window.scrollTo({ top: 0, behavior: "smooth" });

    fetchProfileContent(country);

    setStateLoading(true);

    try {
      const response = await fetch(
        `${STATES_API}?country=${encodeURIComponent(getCommonName(country))}`
      );

      if (!response.ok) {
        throw new Error("States could not be loaded.");
      }

      const result = await response.json();

      if (result.error) {
        throw new Error(result.msg || "States unavailable.");
      }

      setStates(result.data?.states || []);
    } catch (err) {
      console.warn("States unavailable:", err.message);
      setStates([]);
    } finally {
      setStateLoading(false);
    }
  };

  const openState = async (state) => {
    setSelectedState(state);
    setActiveTab("overview");
    setStateSearch("");
    setStatePhoto("");
    setProfileLoading(true);
    setSections({});
    window.scrollTo({ top: 0, behavior: "smooth" });

    const stateName = state.name.replace(/\s+State$/i, "");
    const countryName = getCommonName(selectedCountry);

    const photoId = ++photoRequest.current;
    fetchPhoto(state.name).then((src) => {
      if (photoId === photoRequest.current) setStatePhoto(src);
    });

    try {
      const results = await Promise.allSettled([
        wikiSearch(`tourist attractions in ${stateName} ${countryName}`),
        wikiSearch(`famous people from ${stateName} ${countryName}`),
        wikiSearch(`food cuisine in ${stateName} ${countryName}`),
      ]);

      setSections({
        attractions: results[0].status === "fulfilled" ? results[0].value : [],
        people: results[1].status === "fulfilled" ? results[1].value : [],
        food: results[2].status === "fulfilled" ? results[2].value : [],
      });
    } finally {
      setProfileLoading(false);
    }
  };

  const backToDirectory = () => {
    setSelectedCountry(null);
    setSelectedState(null);
    setSearch("");
    setRegion("All regions");
    setShowFavorites(false);
    setSections({});
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const backToCountry = () => {
    setSelectedState(null);
    setActiveTab("overview");
    setSections({});
    setStatePhoto("");
    fetchProfileContent(selectedCountry);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const locationName = selectedState
    ? `${selectedState.name}, ${getCommonName(selectedCountry)}`
    : getCommonName(selectedCountry);

  const heroPhoto = selectedState
    ? statePhoto || countryPhoto
    : countryPhoto;

  const displayCards = (items, emptyText) => {
    if (profileLoading) {
      return <div className="inline-loading">Discovering information...</div>;
    }

    if (!items?.length) {
      return <div className="empty-inline">{emptyText}</div>;
    }

    return (
      <div className="discovery-grid">
        {items.map((item, index) => (
          <a
            className="discovery-card"
            href={item.url}
            target="_blank"
            rel="noreferrer"
            key={`${item.title}-${index}`}
          >
            <div className="discovery-image">
              {item.image ? (
                <img src={item.image} alt={item.title} loading="lazy" />
              ) : (
                <div className="image-placeholder">WORLDATLAS</div>
              )}
              <span className="image-arrow">↗</span>
            </div>
            <div className="discovery-copy">
              <h3>{item.title}</h3>
              <p>{item.description}</p>
              <span className="read-link">Explore article ↗</span>
            </div>
          </a>
        ))}
      </div>
    );
  };

  const openExternal = (url) =>
    window.open(url, "_blank", "noopener,noreferrer");

  return (
    <div className="world-app">
      <header className="topbar">
        <div className="topbar-inner">
          <button className="logo" onClick={backToDirectory}>
            <span className="logo-mark">W</span>
            <span>
              WORLD<span>ATLAS</span>
            </span>
          </button>

          <nav className="top-nav">
            <button onClick={backToDirectory}>Explore</button>
            <button
              onClick={() => {
                backToDirectory();
                setShowFavorites(true);
              }}
            >
              Saved places
            </button>
          </nav>

          <button
            className="nav-favorite"
            onClick={() => {
              backToDirectory();
              setShowFavorites(true);
            }}
          >
            <span>♡</span> Saved ({favorites.length})
          </button>
        </div>
      </header>

      <main>
        {!selectedCountry ? (
          <>
            <section className="landing-hero">
              <div className="hero-shade"></div>
              <div className="landing-content">
                <span className="overline">THE WORLD IS YOURS TO EXPLORE</span>
                <h1>
                  Find your place
                  <br />
                  <em>in the world.</em>
                </h1>
                <p>
                  Discover remarkable countries, explore hidden destinations,
                  and learn the stories that make every place unique.
                </p>

                <div className="hero-search">
                  <span>⌕</span>
                  <input
                    value={search}
                    onChange={(event) => {
                      setSearch(event.target.value);
                      setShowFavorites(false);
                    }}
                    placeholder="Where would you like to explore?"
                  />
                  <button
                    onClick={() =>
                      document
                        .getElementById("country-directory")
                        ?.scrollIntoView({ behavior: "smooth" })
                    }
                  >
                    Explore
                  </button>
                </div>

                <div className="hero-footnote">
                  <span>195+ COUNTRIES</span>
                  <i></i>
                  <span>GLOBAL DISCOVERY</span>
                  <i></i>
                  <span>ONE WORLD</span>
                </div>
              </div>
              <div className="hero-side-note">DISCOVER · LEARN · EXPERIENCE</div>
            </section>

            <section className="intro-strip">
              <div>
                <span className="section-kicker">BEYOND THE MAP</span>
                <h2>The world has more to offer.</h2>
              </div>
              <p>
                From iconic landmarks to local food, explore the people,
                places and cultures that give every destination its identity.
              </p>
            </section>

            <section className="directory-section" id="country-directory">
              <div className="directory-heading">
                <div>
                  <span className="section-kicker">YOUR NEXT DISCOVERY</span>
                  <h2>
                    {showFavorites ? "Your saved places" : "Explore countries"}
                  </h2>
                  <p>
                    {showFavorites
                      ? "Your collection of destinations."
                      : "Choose a destination and start exploring."}
                  </p>
                </div>

                <div className="directory-total">
                  <strong>{filteredCountries.length}</strong>
                  <span>{showFavorites ? "SAVED" : "DESTINATIONS"}</span>
                </div>
              </div>

              <div className="directory-tools">
                <label className="directory-search">
                  <span>⌕</span>
                  <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search a country or capital..."
                  />
                  {search && <button onClick={() => setSearch("")}>×</button>}
                </label>

                <select
                  value={region}
                  onChange={(event) => setRegion(event.target.value)}
                >
                  {regions.map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>

                <button
                  className={`saved-filter ${showFavorites ? "active" : ""}`}
                  onClick={() => setShowFavorites(!showFavorites)}
                >
                  ♡ Favorites
                </button>
              </div>

              {loading ? (
                <div className="loading-screen">
                  <div className="spinner"></div>
                  <h3>Preparing your world...</h3>
                  <p>Loading country information.</p>
                </div>
              ) : error ? (
                <div className="message-panel">
                  <h3>Something went wrong</h3>
                  <p>{error}</p>
                  <button onClick={() => window.location.reload()}>
                    Try again
                  </button>
                </div>
              ) : filteredCountries.length === 0 ? (
                <div className="message-panel">
                  <h3>No destinations found</h3>
                  <p>Try another search or clear your filters.</p>
                  <button onClick={backToDirectory}>Show all countries</button>
                </div>
              ) : (
                <div className="country-grid">
                  {filteredCountries.map((country) => (
                    <article className="country-card" key={country.cca3}>
                      <button
                        className="country-open"
                        onClick={() => openCountry(country)}
                      >
                        <div className="country-flag">
                          <img
                            src={getFlag(country)}
                            alt={`${getCommonName(country)} flag`}
                            loading="lazy"
                          />
                          <span>EXPLORE ↗</span>
                        </div>
                        <div className="country-card-body">
                          <span className="country-region">
                            {country.region || "WORLD"}
                          </span>
                          <h3>{getCommonName(country)}</h3>
                          <div className="country-card-meta">
                            <span>Capital</span>
                            <strong>{country.capital[0] || "N/A"}</strong>
                          </div>
                          <div className="country-card-meta">
                            <span>Population</span>
                            <strong>{numberFormat(country.population)}</strong>
                          </div>
                        </div>
                      </button>
                      <button
                        className={`heart-button ${
                          favorites.includes(country.cca3) ? "is-saved" : ""
                        }`}
                        onClick={() => toggleFavorite(country.cca3)}
                        aria-label="Save country"
                      >
                        {favorites.includes(country.cca3) ? "♥" : "♡"}
                      </button>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </>
        ) : (
          <section className="profile-page">
            <div className="profile-breadcrumb">
              <button onClick={backToDirectory}>WorldAtlas</button>
              <span>/</span>
              <button onClick={backToCountry}>
                {getCommonName(selectedCountry)}
              </button>
              {selectedState && (
                <>
                  <span>/</span>
                  <strong>{selectedState.name}</strong>
                </>
              )}
            </div>

            <section className="profile-hero">
              <div
                className="profile-hero-image"
                style={heroBackground(heroPhoto)}
              >
                <div className="profile-image-overlay"></div>
                <div className="profile-hero-content">
                  <span className="overline">
                    {selectedState ? "STATE DISCOVERY" : "COUNTRY DISCOVERY"}
                  </span>
                  <h1>
                    {selectedState
                      ? selectedState.name
                      : getCommonName(selectedCountry)}
                  </h1>
                  <p>
                    {selectedState
                      ? `Explore ${selectedState.name} and discover its places, people and culture.`
                      : `${getOfficialName(selectedCountry)} — a world of culture, history and unforgettable destinations.`}
                  </p>
                  <div className="profile-hero-actions">
                    {selectedState && (
                      <button className="light-action" onClick={backToCountry}>
                        ← Back to {getCommonName(selectedCountry)}
                      </button>
                    )}
                    <button
                      className="light-action"
                      onClick={() =>
                        openExternal(
                          mapsSearch(locationName, "tourist attractions")
                        )
                      }
                    >
                      Explore on Maps ↗
                    </button>
                  </div>
                </div>
                {!selectedState && getFlag(selectedCountry) && (
                  <img
                    className="profile-flag"
                    src={getFlag(selectedCountry)}
                    alt={`${getCommonName(selectedCountry)} flag`}
                  />
                )}
              </div>
            </section>

            <div className="profile-body">
              {!selectedState && (
                <div className="country-facts">
                  <div>
                    <span>CAPITAL</span>
                    <strong>
                      {selectedCountry.capital.join(", ") || "Not available"}
                    </strong>
                  </div>
                  <div>
                    <span>POPULATION</span>
                    <strong>{numberFormat(selectedCountry.population)}</strong>
                  </div>
                  <div>
                    <span>AREA</span>
                    <strong>{numberFormat(selectedCountry.area)} km²</strong>
                  </div>
                  <div>
                    <span>CONTINENT</span>
                    <strong>
                      {selectedCountry.continents.join(", ") ||
                        selectedCountry.region ||
                        "Not available"}
                    </strong>
                  </div>
                </div>
              )}

              <div className="profile-tabs">
                {[
                  ["overview", "Overview"],
                  ["attractions", "Attractions"],
                  ["people", "Famous people"],
                  ["food", "Food & culture"],
                  ["states", selectedState ? "State details" : "Explore states"],
                ].map(([id, label]) => (
                  <button
                    key={id}
                    className={activeTab === id ? "selected" : ""}
                    onClick={() => setActiveTab(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {activeTab === "overview" && (
                <>
                  <div className="profile-introduction">
                    <div>
                      <span className="section-kicker">
                        GET TO KNOW {selectedState ? "THIS STATE" : "THE COUNTRY"}
                      </span>
                      <h2>Discover what makes this place special.</h2>
                    </div>
                    <p>
                      Explore destinations, discover local culture and learn
                      about the people who make {locationName} unique.
                      Information is gathered from public reference sources.
                    </p>
                  </div>

                  <div className="overview-grid">
                    <button
                      className="overview-tile"
                      onClick={() => setActiveTab("attractions")}
                    >
                      <span className="tile-number">01 / DISCOVER</span>
                      <strong>Tourist attractions</strong>
                      <span>Explore landmarks and remarkable places ↗</span>
                    </button>
                    <button
                      className="overview-tile"
                      onClick={() => setActiveTab("people")}
                    >
                      <span className="tile-number">02 / PEOPLE</span>
                      <strong>Notable people</strong>
                      <span>Meet famous names and personalities ↗</span>
                    </button>
                    <button
                      className="overview-tile"
                      onClick={() => setActiveTab("food")}
                    >
                      <span className="tile-number">03 / CULTURE</span>
                      <strong>Food & restaurants</strong>
                      <span>Discover cuisine and local dining ↗</span>
                    </button>
                    <button
                      className="overview-tile"
                      onClick={() => setActiveTab("states")}
                    >
                      <span className="tile-number">04 / EXPLORE</span>
                      <strong>
                        {selectedState ? "State information" : "Explore states"}
                      </strong>
                      <span>Go deeper into this destination ↗</span>
                    </button>
                  </div>

                  {!selectedState && (
                    <div className="quick-information">
                      <div className="quick-info-card">
                        <span>OFFICIAL LANGUAGES</span>
                        <strong>{getLanguages(selectedCountry)}</strong>
                      </div>
                      <div className="quick-info-card">
                        <span>CURRENCY</span>
                        <strong>{getCurrency(selectedCountry)}</strong>
                      </div>
                      <div className="quick-info-card">
                        <span>SUBREGION</span>
                        <strong>
                          {selectedCountry.subregion || "Not available"}
                        </strong>
                      </div>
                    </div>
                  )}
                </>
              )}

              {activeTab === "attractions" && (
                <section className="discovery-section">
                  <div className="section-heading">
                    <div>
                      <span className="section-kicker">PLACES WORTH DISCOVERING</span>
                      <h2>Tourist attractions</h2>
                      <p>Explore landmarks and destinations through reference articles.</p>
                    </div>
                  </div>
                  {displayCards(
                    sections.attractions,
                    "No attraction articles were found. Try again later."
                  )}
                </section>
              )}

              {activeTab === "people" && (
                <section className="discovery-section">
                  <div className="section-heading">
                    <div>
                      <span className="section-kicker">PEOPLE & PERSONALITIES</span>
                      <h2>Notable people</h2>
                      <p>Discover public figures connected with this destination.</p>
                    </div>
                  </div>
                  {displayCards(
                    sections.people,
                    "No notable people articles were found."
                  )}
                </section>
              )}

              {activeTab === "food" && (
                <section className="discovery-section">
                  <div className="section-heading">
                    <div>
                      <span className="section-kicker">TASTE THE DESTINATION</span>
                      <h2>Food, culture & restaurants</h2>
                      <p>Discover local cuisine and find restaurants in this destination.</p>
                    </div>
                  </div>

                  <div className="restaurant-banner">
                    <div>
                      <span>LOCAL DINING GUIDE</span>
                      <h3>Find places to eat in {locationName}</h3>
                      <p>Explore restaurant listings, reviews and directions on Google Maps.</p>
                    </div>
                    <button onClick={() => openExternal(mapsSearch(locationName))}>
                      Find restaurants ↗
                    </button>
                  </div>

                  <h3 className="subsection-title">Food and cuisine articles</h3>
                  {displayCards(
                    sections.food,
                    "No food articles were found for this destination."
                  )}
                </section>
              )}

              {activeTab === "states" && (
                <section className="states-section">
                  {selectedState ? (
                    <>
                      <button className="text-back" onClick={backToCountry}>
                        ← Return to all states
                      </button>
                      <div className="state-detail-heading">
                        <span className="section-kicker">STATE PROFILE</span>
                        <h2>{selectedState.name}</h2>
                        <p>
                          {selectedState.name} is an administrative division of{" "}
                          {getCommonName(selectedCountry)}.
                        </p>
                      </div>

                      <div className="state-info-grid">
                        <div>
                          <span>STATE</span>
                          <strong>{selectedState.name}</strong>
                        </div>
                        <div>
                          <span>STATE CODE</span>
                          <strong>{selectedState.state_code || "Not supplied"}</strong>
                        </div>
                        <div>
                          <span>COUNTRY</span>
                          <strong>{getCommonName(selectedCountry)}</strong>
                        </div>
                      </div>

                      <div className="state-explore-actions">
                        <button onClick={() => setActiveTab("attractions")}>
                          Explore attractions
                        </button>
                        <button onClick={() => setActiveTab("people")}>
                          Discover notable people
                        </button>
                        <button onClick={() => setActiveTab("food")}>
                          Explore local food
                        </button>
                      </div>

                      <div className="restaurant-banner state-map-banner">
                        <div>
                          <span>EXPLORE THE AREA</span>
                          <h3>Discover {selectedState.name}</h3>
                          <p>Find places, businesses and directions on the map.</p>
                        </div>
                        <button
                          onClick={() =>
                            openExternal(
                              mapsSearch(
                                `${selectedState.name}, ${getCommonName(selectedCountry)}`,
                                "places"
                              )
                            )
                          }
                        >
                          Explore on Maps ↗
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="section-heading">
                        <div>
                          <span className="section-kicker">GO BEYOND THE COUNTRY</span>
                          <h2>Explore states & regions</h2>
                          <p>
                            Select a state or administrative division to open its own profile.
                          </p>
                        </div>
                        <span className="state-count">{states.length} AREAS</span>
                      </div>

                      <label className="state-search">
                        <span>⌕</span>
                        <input
                          value={stateSearch}
                          onChange={(event) => setStateSearch(event.target.value)}
                          placeholder={`Search states in ${getCommonName(selectedCountry)}...`}
                        />
                      </label>

                      {stateLoading ? (
                        <div className="inline-loading">Loading states and regions...</div>
                      ) : filteredStates.length ? (
                        <div className="states-grid">
                          {filteredStates.map((state) => (
                            <button
                              className="state-card"
                              key={`${state.name}-${state.state_code}`}
                              onClick={() => openState(state)}
                            >
                              <span className="state-card-code">
                                {state.state_code || "REGION"}
                              </span>
                              <strong>{state.name}</strong>
                              <span>Explore this area ↗</span>
                            </button>
                          ))}
                        </div>
                      ) : (
                        <div className="empty-inline">
                          {states.length
                            ? "No matching states found."
                            : "State information is not available from the states data source for this country."}
                        </div>
                      )}
                    </>
                  )}
                </section>
              )}

              {!selectedState && (
                <section className="neighbour-section">
                  <div className="section-heading">
                    <div>
                      <span className="section-kicker">CONNECTED DESTINATIONS</span>
                      <h2>Neighbouring countries</h2>
                      <p>Explore countries that share a land border.</p>
                    </div>
                  </div>

                  {getNeighbours(selectedCountry).length ? (
                    <div className="neighbour-list">
                      {getNeighbours(selectedCountry).map((country) => (
                        <button
                          key={country.cca3}
                          onClick={() => openCountry(country)}
                        >
                          <img src={getFlag(country)} alt="" />
                          <span>{getCommonName(country)}</span>
                          <strong>↗</strong>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="empty-inline">
                      No land-border neighbours are listed for this country.
                    </p>
                  )}
                </section>
              )}

              {profileError && <p className="profile-error">{profileError}</p>}

              <div className="profile-bottom-actions">
                <button onClick={backToDirectory}>← Back to all countries</button>
                <button
                  className="save-profile"
                  onClick={() => toggleFavorite(selectedCountry.cca3)}
                >
                  {favorites.includes(selectedCountry.cca3)
                    ? "♥ Saved to favourites"
                    : "♡ Save this country"}
                </button>
              </div>
            </div>
          </section>
        )}
      </main>

      <footer className="site-footer">
        <div className="footer-main">
          <button className="logo footer-logo" onClick={backToDirectory}>
            <span className="logo-mark">W</span>
            <span>
              WORLD<span>ATLAS</span>
            </span>
          </button>
          <p>Explore the world. Discover what connects us.</p>
          <span>Powered by public information APIs</span>
        </div>
        <div className="footer-bottom">
          <span>WORLDATLAS COUNTRY DISCOVERY</span>
          <span>Discover · Learn · Experience</span>
        </div>
      </footer>
    </div>
  );
}

export default App;