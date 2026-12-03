export interface Country {
  code: string; // ISO 3166-1 alpha-2 (e.g. NG, US, GB)
  name: string;
  flag: string;
  currency: string;
  currencySymbol: string;
  dialCode: string;
  states: string[];
}

export const COUNTRIES: Country[] = [
  {
    code: "NG",
    name: "Nigeria",
    flag: "🇳🇬",
    currency: "NGN",
    currencySymbol: "₦",
    dialCode: "+234",
    states: [
      "Abia", "Adamawa", "Akwa Ibom", "Anambra", "Bauchi", "Bayelsa", "Benue", "Borno",
      "Cross River", "Delta", "Ebonyi", "Edo", "Ekiti", "Enugu", "FCT - Abuja", "Gombe",
      "Imo", "Jigawa", "Kaduna", "Kano", "Katsina", "Kebbi", "Kogi", "Kwara", "Lagos",
      "Nasarawa", "Niger", "Ogun", "Ondo", "Osun", "Oyo", "Plateau", "Rivers", "Sokoto",
      "Taraba", "Yobe", "Zamfara",
    ],
  },
  {
    code: "US",
    name: "United States",
    flag: "🇺🇸",
    currency: "USD",
    currencySymbol: "$",
    dialCode: "+1",
    states: [
      "Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado", "Connecticut",
      "Delaware", "Florida", "Georgia", "Hawaii", "Idaho", "Illinois", "Indiana", "Iowa",
      "Kansas", "Kentucky", "Louisiana", "Maine", "Maryland", "Massachusetts", "Michigan",
      "Minnesota", "Mississippi", "Missouri", "Montana", "Nebraska", "Nevada", "New Hampshire",
      "New Jersey", "New Mexico", "New York", "North Carolina", "North Dakota", "Ohio",
      "Oklahoma", "Oregon", "Pennsylvania", "Rhode Island", "South Carolina", "South Dakota",
      "Tennessee", "Texas", "Utah", "Vermont", "Virginia", "Washington", "West Virginia",
      "Wisconsin", "Wyoming",
    ],
  },
  {
    code: "GB",
    name: "United Kingdom",
    flag: "🇬🇧",
    currency: "GBP",
    currencySymbol: "£",
    dialCode: "+44",
    states: [
      "England", "Scotland", "Wales", "Northern Ireland", "Greater London", "West Midlands",
      "Greater Manchester", "West Yorkshire", "South Yorkshire", "Merseyside",
    ],
  },
  {
    code: "CA",
    name: "Canada",
    flag: "🇨🇦",
    currency: "CAD",
    currencySymbol: "CA$",
    dialCode: "+1",
    states: [
      "Alberta", "British Columbia", "Manitoba", "New Brunswick", "Newfoundland and Labrador",
      "Nova Scotia", "Ontario", "Prince Edward Island", "Quebec", "Saskatchewan",
    ],
  },
  {
    code: "GH",
    name: "Ghana",
    flag: "🇬🇭",
    currency: "GHS",
    currencySymbol: "GH₵",
    dialCode: "+233",
    states: [
      "Ashanti", "Bono", "Bono East", "Ahafo", "Central", "Eastern", "Greater Accra",
      "Northern", "Savannah", "North East", "Upper East", "Upper West", "Volta", "Oti",
      "Western", "Western North",
    ],
  },
  {
    code: "KE",
    name: "Kenya",
    flag: "🇰🇪",
    currency: "KES",
    currencySymbol: "KSh",
    dialCode: "+254",
    states: [
      "Nairobi", "Mombasa", "Kisumu", "Nakuru", "Uasin Gishu", "Kiambu", "Machakos",
      "Kilifi", "Kajiado", "Kakamega",
    ],
  },
  {
    code: "ZA",
    name: "South Africa",
    flag: "🇿🇦",
    currency: "ZAR",
    currencySymbol: "R",
    dialCode: "+27",
    states: [
      "Gauteng", "Western Cape", "KwaZulu-Natal", "Eastern Cape", "Free State",
      "Limpopo", "Mpumalanga", "North West", "Northern Cape",
    ],
  },
  {
    code: "AE",
    name: "United Arab Emirates",
    flag: "🇦🇪",
    currency: "AED",
    currencySymbol: "AED",
    dialCode: "+971",
    states: [
      "Abu Dhabi", "Dubai", "Sharjah", "Ajman", "Umm Al Quwain", "Ras Al Khaimah", "Fujairah",
    ],
  },
  {
    code: "IN",
    name: "India",
    flag: "🇮🇳",
    currency: "INR",
    currencySymbol: "₹",
    dialCode: "+91",
    states: [
      "Maharashtra", "Delhi", "Karnataka", "Tamil Nadu", "Telangana", "Gujarat",
      "West Bengal", "Uttar Pradesh", "Rajasthan", "Kerala", "Punjab",
    ],
  },
  {
    code: "DE",
    name: "Germany",
    flag: "🇩🇪",
    currency: "EUR",
    currencySymbol: "€",
    dialCode: "+49",
    states: [
      "Bavaria", "Berlin", "North Rhine-Westphalia", "Baden-Württemberg", "Hamburg",
      "Hesse", "Saxony", "Lower Saxony",
    ],
  },
  {
    code: "FR",
    name: "France",
    flag: "🇫🇷",
    currency: "EUR",
    currencySymbol: "€",
    dialCode: "+33",
    states: [
      "Île-de-France", "Auvergne-Rhône-Alpes", "Provence-Alpes-Côte d'Azur", "Nouvelle-Aquitaine",
      "Occitanie", "Hauts-de-France",
    ],
  },
  {
    code: "AU",
    name: "Australia",
    flag: "🇦🇺",
    currency: "AUD",
    currencySymbol: "A$",
    dialCode: "+61",
    states: [
      "New South Wales", "Victoria", "Queensland", "Western Australia", "South Australia",
      "Tasmania", "Australian Capital Territory",
    ],
  },
];

export function getCountryByCode(code: string | null | undefined): Country {
  if (!code) return COUNTRIES[0]!;
  return COUNTRIES.find((c) => c.code.toUpperCase() === code.toUpperCase()) ?? COUNTRIES[0]!;
}

export function formatLocation(opts: {
  address?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
}): string {
  const parts = [opts.address, opts.city, opts.state].filter(Boolean);
  const countryObj = COUNTRIES.find((c) => c.code === opts.country);
  if (countryObj) parts.push(countryObj.name);
  return parts.join(", ") || "Global";
}
