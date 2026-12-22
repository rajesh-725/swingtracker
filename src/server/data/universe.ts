import type { UniverseStock } from '../../shared/types.js';

export interface SectorDef {
  sector: string;
  indexSymbol: string;
  yahooSymbol: string;
}

export const SECTOR_INDICES: SectorDef[] = [
  { sector: 'Bank', indexSymbol: 'NIFTY BANK', yahooSymbol: '^NSEBANK' },
  { sector: 'IT', indexSymbol: 'NIFTY IT', yahooSymbol: '^CNXIT' },
  { sector: 'Auto', indexSymbol: 'NIFTY AUTO', yahooSymbol: '^CNXAUTO' },
  { sector: 'Pharma', indexSymbol: 'NIFTY PHARMA', yahooSymbol: '^CNXPHARMA' },
  { sector: 'FMCG', indexSymbol: 'NIFTY FMCG', yahooSymbol: '^CNXFMCG' },
  { sector: 'Metal', indexSymbol: 'NIFTY METAL', yahooSymbol: '^CNXMETAL' },
  { sector: 'Energy', indexSymbol: 'NIFTY ENERGY', yahooSymbol: '^CNXENERGY' },
  { sector: 'Realty', indexSymbol: 'NIFTY REALTY', yahooSymbol: '^CNXREALTY' },
  { sector: 'PSU Bank', indexSymbol: 'NIFTY PSU BANK', yahooSymbol: '^CNXPSUBANK' },
  { sector: 'Infra', indexSymbol: 'NIFTY INFRA', yahooSymbol: '^CNXINFRA' },
  { sector: 'Fin Services', indexSymbol: 'NIFTY FIN SERVICE', yahooSymbol: 'NIFTY_FIN_SERVICE.NS' },
  { sector: 'Defence & Cap Goods', indexSymbol: 'NIFTY INDIA DEFENCE', yahooSymbol: '^CNXINFRA' },
];

export const MACRO_SYMBOLS = [
  { key: 'dxy', label: 'US Dollar Index (DXY)', symbol: 'DX-Y.NYB' },
  { key: 'usdinr', label: 'USD / INR', symbol: 'USDINR=X' },
  { key: 'brent', label: 'Brent Crude', symbol: 'BZ=F' },
  { key: 'copper', label: 'Copper Futures', symbol: 'HG=F' },
  { key: 'gold', label: 'Gold Futures', symbol: 'GC=F' },
  { key: 'spx', label: 'S&P 500', symbol: '^GSPC' },
  { key: 'us10y', label: 'US 10Y Yield', symbol: '^TNX' },
  { key: 'vix', label: 'India VIX', symbol: '^INDIAVIX' },
  { key: 'nifty', label: 'Nifty 50', symbol: '^NSEI' },
];

/** Curated Nifty 50 + high-liquidity Nifty Next 50 / F&O leaders (works instantly with zero API keys). */
export const DEFAULT_UNIVERSE: UniverseStock[] = [
  // NIFTY 50 — Banks & Financials
  { symbol: 'HDFCBANK', name: 'HDFC Bank Ltd', sector: 'Bank', industry: 'Banks', basicIndustry: 'Private Sector Bank', indexTier: 'NIFTY50' },
  { symbol: 'ICICIBANK', name: 'ICICI Bank Ltd', sector: 'Bank', industry: 'Banks', basicIndustry: 'Private Sector Bank', indexTier: 'NIFTY50' },
  { symbol: 'SBIN', name: 'State Bank of India', sector: 'PSU Bank', industry: 'Banks', basicIndustry: 'Public Sector Bank', indexTier: 'NIFTY50' },
  { symbol: 'KOTAKBANK', name: 'Kotak Mahindra Bank Ltd', sector: 'Bank', industry: 'Banks', basicIndustry: 'Private Sector Bank', indexTier: 'NIFTY50' },
  { symbol: 'AXISBANK', name: 'Axis Bank Ltd', sector: 'Bank', industry: 'Banks', basicIndustry: 'Private Sector Bank', indexTier: 'NIFTY50' },
  { symbol: 'INDUSINDBK', name: 'IndusInd Bank Ltd', sector: 'Bank', industry: 'Banks', basicIndustry: 'Private Sector Bank', indexTier: 'NIFTY50' },
  { symbol: 'BAJFINANCE', name: 'Bajaj Finance Ltd', sector: 'Fin Services', industry: 'Finance', basicIndustry: 'Non Banking Financial Company (NBFC)', indexTier: 'NIFTY50' },
  { symbol: 'BAJAJFINSV', name: 'Bajaj Finserv Ltd', sector: 'Fin Services', industry: 'Finance', basicIndustry: 'Holding Company', indexTier: 'NIFTY50' },
  { symbol: 'JIOFIN', name: 'Jio Financial Services Ltd', sector: 'Fin Services', industry: 'Finance', basicIndustry: 'Non Banking Financial Company (NBFC)', indexTier: 'NIFTY50' },
  { symbol: 'SHRIRAMFIN', name: 'Shriram Finance Ltd', sector: 'Fin Services', industry: 'Finance', basicIndustry: 'Non Banking Financial Company (NBFC)', indexTier: 'NIFTY50' },
  { symbol: 'HDFCLIFE', name: 'HDFC Life Insurance Co Ltd', sector: 'Fin Services', industry: 'Insurance', basicIndustry: 'Life Insurance', indexTier: 'NIFTY50' },
  { symbol: 'SBILIFE', name: 'SBI Life Insurance Co Ltd', sector: 'Fin Services', industry: 'Insurance', basicIndustry: 'Life Insurance', indexTier: 'NIFTY50' },

  // NIFTY 50 — IT
  { symbol: 'TCS', name: 'Tata Consultancy Services Ltd', sector: 'IT', industry: 'IT - Software', basicIndustry: 'Computers - Software & Consulting', indexTier: 'NIFTY50' },
  { symbol: 'INFY', name: 'Infosys Ltd', sector: 'IT', industry: 'IT - Software', basicIndustry: 'Computers - Software & Consulting', indexTier: 'NIFTY50' },
  { symbol: 'HCLTECH', name: 'HCL Technologies Ltd', sector: 'IT', industry: 'IT - Software', basicIndustry: 'Computers - Software & Consulting', indexTier: 'NIFTY50' },
  { symbol: 'WIPRO', name: 'Wipro Ltd', sector: 'IT', industry: 'IT - Software', basicIndustry: 'Computers - Software & Consulting', indexTier: 'NIFTY50' },
  { symbol: 'TECHM', name: 'Tech Mahindra Ltd', sector: 'IT', industry: 'IT - Software', basicIndustry: 'Computers - Software & Consulting', indexTier: 'NIFTY50' },

  // NIFTY 50 — Energy, Power & Infra
  { symbol: 'RELIANCE', name: 'Reliance Industries Ltd', sector: 'Energy', industry: 'Petroleum Products', basicIndustry: 'Refineries & Marketing', indexTier: 'NIFTY50' },
  { symbol: 'ONGC', name: 'Oil & Natural Gas Corp Ltd', sector: 'Energy', industry: 'Oil', basicIndustry: 'Oil Exploration & Production', indexTier: 'NIFTY50' },
  { symbol: 'BPCL', name: 'Bharat Petroleum Corp Ltd', sector: 'Energy', industry: 'Petroleum Products', basicIndustry: 'Refineries & Marketing', indexTier: 'NIFTY50' },
  { symbol: 'NTPC', name: 'NTPC Ltd', sector: 'Energy', industry: 'Power', basicIndustry: 'Power Generation', indexTier: 'NIFTY50' },
  { symbol: 'POWERGRID', name: 'Power Grid Corp of India Ltd', sector: 'Energy', industry: 'Power', basicIndustry: 'Integrated Power Utilities', indexTier: 'NIFTY50' },
  { symbol: 'COALINDIA', name: 'Coal India Ltd', sector: 'Energy', industry: 'Consumable Fuels', basicIndustry: 'Coal', indexTier: 'NIFTY50' },
  { symbol: 'LT', name: 'Larsen & Toubro Ltd', sector: 'Infra', industry: 'Construction', basicIndustry: 'Civil Construction', indexTier: 'NIFTY50' },
  { symbol: 'ADANIPORTS', name: 'Adani Ports & SEZ Ltd', sector: 'Infra', industry: 'Transport Infrastructure', basicIndustry: 'Port & Port services', indexTier: 'NIFTY50' },
  { symbol: 'ADANIENT', name: 'Adani Enterprises Ltd', sector: 'Metal', industry: 'Metals & Minerals Trading', basicIndustry: 'Trading & Distributors', indexTier: 'NIFTY50' },
  { symbol: 'ULTRACEMCO', name: 'UltraTech Cement Ltd', sector: 'Infra', industry: 'Cement', basicIndustry: 'Cement & Cement Products', indexTier: 'NIFTY50' },
  { symbol: 'GRASIM', name: 'Grasim Industries Ltd', sector: 'Infra', industry: 'Cement', basicIndustry: 'Cement & Cement Products', indexTier: 'NIFTY50' },
  { symbol: 'BHARTIARTL', name: 'Bharti Airtel Ltd', sector: 'Infra', industry: 'Telecom', basicIndustry: 'Telecom - Cellular & Fixed line services', indexTier: 'NIFTY50' },
  { symbol: 'BEL', name: 'Bharat Electronics Ltd', sector: 'Defence & Cap Goods', industry: 'Aerospace & Defense', basicIndustry: 'Aerospace & Defense', indexTier: 'NIFTY50' },

  // NIFTY 50 — Auto
  { symbol: 'MARUTI', name: 'Maruti Suzuki India Ltd', sector: 'Auto', industry: 'Automobiles', basicIndustry: 'Passenger Cars & Utility Vehicles', indexTier: 'NIFTY50' },
  { symbol: 'TATAMOTORS', name: 'Tata Motors Ltd', sector: 'Auto', industry: 'Automobiles', basicIndustry: 'Passenger Cars & Utility Vehicles', indexTier: 'NIFTY50' },
  { symbol: 'M&M', name: 'Mahindra & Mahindra Ltd', sector: 'Auto', industry: 'Automobiles', basicIndustry: 'Passenger Cars & Utility Vehicles', indexTier: 'NIFTY50' },
  { symbol: 'BAJAJ-AUTO', name: 'Bajaj Auto Ltd', sector: 'Auto', industry: 'Automobiles', basicIndustry: '2/3 Wheelers', indexTier: 'NIFTY50' },
  { symbol: 'EICHERMOT', name: 'Eicher Motors Ltd', sector: 'Auto', industry: 'Automobiles', basicIndustry: '2/3 Wheelers', indexTier: 'NIFTY50' },
  { symbol: 'HEROMOTOCO', name: 'Hero MotoCorp Ltd', sector: 'Auto', industry: 'Automobiles', basicIndustry: '2/3 Wheelers', indexTier: 'NIFTY50' },

  // NIFTY 50 — Pharma & Healthcare
  { symbol: 'SUNPHARMA', name: 'Sun Pharmaceutical Industries Ltd', sector: 'Pharma', industry: 'Pharmaceuticals', basicIndustry: 'Pharmaceuticals', indexTier: 'NIFTY50' },
  { symbol: 'CIPLA', name: 'Cipla Ltd', sector: 'Pharma', industry: 'Pharmaceuticals', basicIndustry: 'Pharmaceuticals', indexTier: 'NIFTY50' },
  { symbol: 'DRREDDY', name: "Dr Reddy's Laboratories Ltd", sector: 'Pharma', industry: 'Pharmaceuticals', basicIndustry: 'Pharmaceuticals', indexTier: 'NIFTY50' },
  { symbol: 'APOLLOHOSP', name: 'Apollo Hospitals Enterprise Ltd', sector: 'Pharma', industry: 'Healthcare Services', basicIndustry: 'Hospital', indexTier: 'NIFTY50' },

  // NIFTY 50 — FMCG & Consumption
  { symbol: 'ITC', name: 'ITC Ltd', sector: 'FMCG', industry: 'Diversified FMCG', basicIndustry: 'Diversified FMCG', indexTier: 'NIFTY50' },
  { symbol: 'HINDUNILVR', name: 'Hindustan Unilever Ltd', sector: 'FMCG', industry: 'Diversified FMCG', basicIndustry: 'Diversified FMCG', indexTier: 'NIFTY50' },
  { symbol: 'NESTLEIND', name: 'Nestle India Ltd', sector: 'FMCG', industry: 'Food Products', basicIndustry: 'Packaged Foods', indexTier: 'NIFTY50' },
  { symbol: 'BRITANNIA', name: 'Britannia Industries Ltd', sector: 'FMCG', industry: 'Food Products', basicIndustry: 'Packaged Foods', indexTier: 'NIFTY50' },
  { symbol: 'TATACONSUM', name: 'Tata Consumer Products Ltd', sector: 'FMCG', industry: 'Agricultural Food', basicIndustry: 'Tea & Coffee', indexTier: 'NIFTY50' },
  { symbol: 'TITAN', name: 'Titan Company Ltd', sector: 'FMCG', industry: 'Consumer Durables', basicIndustry: 'Gems Jewellery And Watches', indexTier: 'NIFTY50' },
  { symbol: 'ASIANPAINT', name: 'Asian Paints Ltd', sector: 'FMCG', industry: 'Consumer Durables', basicIndustry: 'Paints', indexTier: 'NIFTY50' },
  { symbol: 'TRENT', name: 'Trent Ltd', sector: 'FMCG', industry: 'Retailing', basicIndustry: 'Speciality Retail', indexTier: 'NIFTY50' },

  // NIFTY 50 — Metals
  { symbol: 'TATASTEEL', name: 'Tata Steel Ltd', sector: 'Metal', industry: 'Ferrous Metals', basicIndustry: 'Iron & Steel', indexTier: 'NIFTY50' },
  { symbol: 'JSWSTEEL', name: 'JSW Steel Ltd', sector: 'Metal', industry: 'Ferrous Metals', basicIndustry: 'Iron & Steel', indexTier: 'NIFTY50' },
  { symbol: 'HINDALCO', name: 'Hindalco Industries Ltd', sector: 'Metal', industry: 'Non - Ferrous Metals', basicIndustry: 'Aluminium', indexTier: 'NIFTY50' },

  // HIGH-MOMENTUM NIFTY NEXT 50 / F&O LEADERS
  { symbol: 'HAL', name: 'Hindustan Aeronautics Ltd', sector: 'Defence & Cap Goods', industry: 'Aerospace & Defense', basicIndustry: 'Aerospace & Defense', indexTier: 'NIFTY_NEXT50' },
  { symbol: 'MAZDOCK', name: 'Mazagon Dock Shipbuilders Ltd', sector: 'Defence & Cap Goods', industry: 'Aerospace & Defense', basicIndustry: 'Ship Building & Allied Services', indexTier: 'FNO' },
  { symbol: 'SIEMENS', name: 'Siemens Ltd', sector: 'Defence & Cap Goods', industry: 'Electrical Equipment', basicIndustry: 'Heavy Electrical Equipment', indexTier: 'NIFTY_NEXT50' },
  { symbol: 'ABB', name: 'ABB India Ltd', sector: 'Defence & Cap Goods', industry: 'Electrical Equipment', basicIndustry: 'Heavy Electrical Equipment', indexTier: 'NIFTY_NEXT50' },
  { symbol: 'CGPOWER', name: 'CG Power and Industrial Solutions Ltd', sector: 'Defence & Cap Goods', industry: 'Electrical Equipment', basicIndustry: 'Heavy Electrical Equipment', indexTier: 'NIFTY_NEXT50' },
  { symbol: 'CUMMINSIND', name: 'Cummins India Ltd', sector: 'Defence & Cap Goods', industry: 'Industrial Products', basicIndustry: 'Compressors Pumps & Diesel Engines', indexTier: 'FNO' },
  { symbol: 'BANKBARODA', name: 'Bank of Baroda', sector: 'PSU Bank', industry: 'Banks', basicIndustry: 'Public Sector Bank', indexTier: 'NIFTY_NEXT50' },
  { symbol: 'PNB', name: 'Punjab National Bank', sector: 'PSU Bank', industry: 'Banks', basicIndustry: 'Public Sector Bank', indexTier: 'NIFTY_NEXT50' },
  { symbol: 'CANBK', name: 'Canara Bank', sector: 'PSU Bank', industry: 'Banks', basicIndustry: 'Public Sector Bank', indexTier: 'NIFTY_NEXT50' },
  { symbol: 'FEDERALBNK', name: 'Federal Bank Ltd', sector: 'Bank', industry: 'Banks', basicIndustry: 'Private Sector Bank', indexTier: 'FNO' },
  { symbol: 'CHOLAFIN', name: 'Cholamandalam Investment & Fin', sector: 'Fin Services', industry: 'Finance', basicIndustry: 'Non Banking Financial Company (NBFC)', indexTier: 'NIFTY_NEXT50' },
  { symbol: 'PFC', name: 'Power Finance Corp Ltd', sector: 'Fin Services', industry: 'Finance', basicIndustry: 'Financial Institution', indexTier: 'NIFTY_NEXT50' },
  { symbol: 'RECLTD', name: 'REC Ltd', sector: 'Fin Services', industry: 'Finance', basicIndustry: 'Financial Institution', indexTier: 'NIFTY_NEXT50' },
  { symbol: 'BSE', name: 'BSE Ltd', sector: 'Fin Services', industry: 'Capital Markets', basicIndustry: 'Exchange and Data Platform', indexTier: 'FNO' },
  { symbol: 'CDSL', name: 'Central Depository Services Ltd', sector: 'Fin Services', industry: 'Capital Markets', basicIndustry: 'Depositories Clearing Houses and Other Intermediaries', indexTier: 'FNO' },
  { symbol: 'PERSISTENT', name: 'Persistent Systems Ltd', sector: 'IT', industry: 'IT - Software', basicIndustry: 'Computers - Software & Consulting', indexTier: 'FNO' },
  { symbol: 'COFORGE', name: 'Coforge Ltd', sector: 'IT', industry: 'IT - Software', basicIndustry: 'Computers - Software & Consulting', indexTier: 'FNO' },
  { symbol: 'LTIM', name: 'LTIMindtree Ltd', sector: 'IT', industry: 'IT - Software', basicIndustry: 'Computers - Software & Consulting', indexTier: 'NIFTY_NEXT50' },
  { symbol: 'KPITTECH', name: 'KPIT Technologies Ltd', sector: 'IT', industry: 'IT - Software', basicIndustry: 'Computers - Software & Consulting', indexTier: 'FNO' },
  { symbol: 'DLF', name: 'DLF Ltd', sector: 'Realty', industry: 'Realty', basicIndustry: 'Residential Commercial Projects', indexTier: 'NIFTY_NEXT50' },
  { symbol: 'GODREJPROP', name: 'Godrej Properties Ltd', sector: 'Realty', industry: 'Realty', basicIndustry: 'Residential Commercial Projects', indexTier: 'FNO' },
  { symbol: 'OBEROIRLTY', name: 'Oberoi Realty Ltd', sector: 'Realty', industry: 'Realty', basicIndustry: 'Residential Commercial Projects', indexTier: 'FNO' },
  { symbol: 'LODHA', name: 'Macrotech Developers Ltd', sector: 'Realty', industry: 'Realty', basicIndustry: 'Residential Commercial Projects', indexTier: 'NIFTY_NEXT50' },
  { symbol: 'DIVISLAB', name: "Divi's Laboratories Ltd", sector: 'Pharma', industry: 'Pharmaceuticals', basicIndustry: 'Pharmaceuticals', indexTier: 'NIFTY_NEXT50' },
  { symbol: 'LUPIN', name: 'Lupin Ltd', sector: 'Pharma', industry: 'Pharmaceuticals', basicIndustry: 'Pharmaceuticals', indexTier: 'FNO' },
  { symbol: 'AUROPHARMA', name: 'Aurobindo Pharma Ltd', sector: 'Pharma', industry: 'Pharmaceuticals', basicIndustry: 'Pharmaceuticals', indexTier: 'FNO' },
  { symbol: 'MAXHEALTH', name: 'Max Healthcare Institute Ltd', sector: 'Pharma', industry: 'Healthcare Services', basicIndustry: 'Hospital', indexTier: 'FNO' },
  { symbol: 'TVSMOTOR', name: 'TVS Motor Company Ltd', sector: 'Auto', industry: 'Automobiles', basicIndustry: '2/3 Wheelers', indexTier: 'NIFTY_NEXT50' },
  { symbol: 'MOTHERSON', name: 'Samvardhana Motherson Intl Ltd', sector: 'Auto', industry: 'Auto Components', basicIndustry: 'Auto Components & Equipments', indexTier: 'NIFTY_NEXT50' },
  { symbol: 'ASHOKLEY', name: 'Ashok Leyland Ltd', sector: 'Auto', industry: 'Automobiles', basicIndustry: 'Commercial Vehicles', indexTier: 'FNO' },
  { symbol: 'VEDL', name: 'Vedanta Ltd', sector: 'Metal', industry: 'Diversified Metals', basicIndustry: 'Diversified Metals', indexTier: 'NIFTY_NEXT50' },
  { symbol: 'JINDALSTEL', name: 'Jindal Steel & Power Ltd', sector: 'Metal', industry: 'Ferrous Metals', basicIndustry: 'Iron & Steel', indexTier: 'NIFTY_NEXT50' },
  { symbol: 'NATIONALUM', name: 'National Aluminium Co Ltd', sector: 'Metal', industry: 'Non - Ferrous Metals', basicIndustry: 'Aluminium', indexTier: 'FNO' },
  { symbol: 'INDIGO', name: 'InterGlobe Aviation Ltd', sector: 'Infra', industry: 'Aviation', basicIndustry: 'Airline', indexTier: 'NIFTY_NEXT50' },
  { symbol: 'DIXON', name: 'Dixon Technologies (India) Ltd', sector: 'FMCG', industry: 'Consumer Durables', basicIndustry: 'Consumer Electronics', indexTier: 'FNO' },
  { symbol: 'VBL', name: 'Varun Beverages Ltd', sector: 'FMCG', industry: 'Beverages', basicIndustry: 'Packaged Foods', indexTier: 'NIFTY_NEXT50' },
  { symbol: 'ETERNAL', name: 'Eternal Ltd', sector: 'FMCG', industry: 'Retailing', basicIndustry: 'E-Retail/ E-Commerce', indexTier: 'NIFTY_NEXT50' },
  { symbol: 'POLYCAB', name: 'Polycab India Ltd', sector: 'Defence & Cap Goods', industry: 'Electrical Equipment', basicIndustry: 'Cables - Electricals', indexTier: 'FNO' },
  { symbol: 'HAVELLS', name: 'Havells India Ltd', sector: 'FMCG', industry: 'Consumer Durables', basicIndustry: 'Household Appliances', indexTier: 'NIFTY_NEXT50' },
  { symbol: 'TATAPOWER', name: 'Tata Power Co Ltd', sector: 'Energy', industry: 'Power', basicIndustry: 'Integrated Power Utilities', indexTier: 'NIFTY_NEXT50' },
  { symbol: 'GAIL', name: 'GAIL (India) Ltd', sector: 'Energy', industry: 'Gas', basicIndustry: 'LPG/CNG/PNG/LNG Supplier', indexTier: 'NIFTY_NEXT50' },
  { symbol: 'IOC', name: 'Indian Oil Corp Ltd', sector: 'Energy', industry: 'Petroleum Products', basicIndustry: 'Refineries & Marketing', indexTier: 'NIFTY_NEXT50' },
  { symbol: 'AMBUJACEM', name: 'Ambuja Cements Ltd', sector: 'Infra', industry: 'Cement', basicIndustry: 'Cement & Cement Products', indexTier: 'NIFTY_NEXT50' },
  { symbol: 'RVNL', name: 'Rail Vikas Nigam Ltd', sector: 'Infra', industry: 'Construction', basicIndustry: 'Civil Construction', indexTier: 'FNO' },
  { symbol: 'IRCTC', name: 'IRCTC Ltd', sector: 'Infra', industry: 'Tour Travel', basicIndustry: 'Tour Travel Related Services', indexTier: 'FNO' },
  { symbol: 'PIDILITIND', name: 'Pidilite Industries Ltd', sector: 'FMCG', industry: 'Chemicals', basicIndustry: 'Specialty Chemicals', indexTier: 'NIFTY_NEXT50' },
  { symbol: 'SRF', name: 'SRF Ltd', sector: 'FMCG', industry: 'Chemicals', basicIndustry: 'Specialty Chemicals', indexTier: 'FNO' },
  { symbol: 'JSWENERGY', name: 'JSW Energy Ltd', sector: 'Energy', industry: 'Power', basicIndustry: 'Power Generation', indexTier: 'NIFTY_NEXT50' },
  { symbol: 'SOLARINDS', name: 'Solar Industries India Ltd', sector: 'Defence & Cap Goods', industry: 'Chemicals', basicIndustry: 'Aerospace & Defense', indexTier: 'FNO' },
];

export const UNIVERSE_MAP = new Map(DEFAULT_UNIVERSE.map((s) => [s.symbol, s]));
