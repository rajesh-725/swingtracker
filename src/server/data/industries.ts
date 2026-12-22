export interface MacroDriverDef {
  factor: 'brent' | 'usdinr' | 'copper' | 'spx' | 'dxy' | 'us10y' | 'gold' | 'rates' | 'capex' | 'credit' | 'rural' | 'consumer' | 'reg' | 'china';
  effect: 1 | -1 | 0;
  why: string;
}

export const FACTOR_LABELS: Record<string, string> = {
  brent: 'Brent Crude Oil',
  usdinr: 'USD / INR (Rupee weakness)',
  copper: 'Copper / Global Metals',
  spx: 'S&P 500 / US Risk Sentiment',
  dxy: 'US Dollar Index (DXY)',
  us10y: 'US 10Y Treasury Yield',
  gold: 'Gold Price',
  rates: 'Domestic Interest Rates',
  capex: 'Govt & Private Capex',
  credit: 'Credit / Loan Growth',
  rural: 'Monsoon & Rural Demand',
  consumer: 'Urban Consumption',
  reg: 'Regulation & Approvals',
  china: 'Chinese Import Competition',
};

export const SECTOR_MARGIN_NORMS: Record<string, number> = {
  IT: 16,
  Pharma: 14,
  Bank: 18,
  'PSU Bank': 14,
  'Fin Services': 20,
  FMCG: 14,
  Auto: 7,
  Metal: 8,
  Energy: 7,
  Infra: 10,
  Realty: 20,
  'Defence & Cap Goods': 12,
};

export const INDUSTRY_PROFILES: Record<string, { what: string; drivers: MacroDriverDef[] }> = {
  'Private Sector Bank': {
    what: 'Collects retail and corporate deposits and lends across mortgages, vehicles, cards, and business loans, earning net interest margin plus fees.',
    drivers: [
      { factor: 'credit', effect: 1, why: 'loan growth drives net interest income' },
      { factor: 'us10y', effect: -1, why: 'higher global yields pressure FII bank flows' },
      { factor: 'reg', effect: -1, why: 'RBI liquidity, LCR, and provisioning norms' },
    ],
  },
  'Public Sector Bank': {
    what: 'Government-backed commercial bank earning interest spread and treasury income across a wide domestic branch footprint.',
    drivers: [
      { factor: 'credit', effect: 1, why: 'credit growth and asset-quality cycle' },
      { factor: 'capex', effect: 1, why: 'corporate and infrastructure project lending' },
      { factor: 'reg', effect: -1, why: 'sovereign policy and RBI directives' },
    ],
  },
  'Non Banking Financial Company (NBFC)': {
    what: 'Provides retail, vehicle, gold, or MSME credit without relying on traditional low-cost CASA deposits.',
    drivers: [
      { factor: 'credit', effect: 1, why: 'AUM expansion sustains EPS compounding' },
      { factor: 'us10y', effect: -1, why: 'wholesale funding costs and valuation multiples' },
      { factor: 'reg', effect: -1, why: 'RBI risk-weight changes' },
    ],
  },
  'Computers - Software & Consulting': {
    what: 'Delivers enterprise IT consulting, cloud, digital, and AI engineering services primarily to US and European clients billed in USD.',
    drivers: [
      { factor: 'spx', effect: 1, why: 'US enterprise tech budgets follow macro confidence' },
      { factor: 'usdinr', effect: 1, why: 'USD revenues vs INR cost base boost margins' },
      { factor: 'us10y', effect: -1, why: 'high rates weigh on global tech multiples' },
    ],
  },
  Pharmaceuticals: {
    what: 'Manufactures formulations, specialty drugs, and APIs for Indian branded markets and regulated export markets (US/EU).',
    drivers: [
      { factor: 'usdinr', effect: 1, why: 'export realizations improve on weaker INR' },
      { factor: 'dxy', effect: 1, why: 'defensive export tilt during strong dollar phases' },
      { factor: 'reg', effect: -1, why: 'US FDA plant inspections and pricing pressure' },
    ],
  },
  'Passenger Cars & Utility Vehicles': {
    what: 'Designs, manufactures, and sells SUVs, passenger cars, EVs, and light commercial vehicles domestically and for export.',
    drivers: [
      { factor: 'brent', effect: -1, why: 'higher fuel costs dampens ownership sentiment' },
      { factor: 'copper', effect: -1, why: 'metal & input cost inflation compresses margins' },
      { factor: 'consumer', effect: 1, why: 'urban discretionary demand and auto financing' },
    ],
  },
  '2/3 Wheelers': {
    what: 'Manufactures motorcycles, scooters, EVs, and three-wheelers serving both rural/commuter and premium segments.',
    drivers: [
      { factor: 'rural', effect: 1, why: 'rural incomes and monsoon drive entry-level demand' },
      { factor: 'brent', effect: -1, why: 'higher petrol costs affect commuter volumes' },
      { factor: 'copper', effect: -1, why: 'raw material cost trends' },
    ],
  },
  'Refineries & Marketing': {
    what: 'Processes crude oil into petrol, diesel, ATF, and petrochemicals, earning refining margins (GRMs) and marketing spreads.',
    drivers: [
      { factor: 'brent', effect: 0, why: 'sharp crude swings create inventory & margin volatility' },
      { factor: 'usdinr', effect: -1, why: 'crude imports are denominated in USD' },
      { factor: 'reg', effect: -1, why: 'domestic fuel price intervention risk' },
    ],
  },
  'Oil Exploration & Production': {
    what: 'Explores, develops, and produces upstream crude oil and natural gas.',
    drivers: [
      { factor: 'brent', effect: 1, why: 'higher crude prices expand upstream realizations' },
      { factor: 'reg', effect: -1, why: 'windfall tax and gas pricing policy' },
    ],
  },
  'Aerospace & Defense': {
    what: 'Builds aircraft, radars, missiles, naval vessels, and defence electronics largely against multi-year government order books.',
    drivers: [
      { factor: 'capex', effect: 1, why: 'indigenisation and sovereign defence capex' },
      { factor: 'reg', effect: 0, why: 'lumpiness of procurement approvals' },
    ],
  },
  'Heavy Electrical Equipment': {
    what: 'Manufactures transformers, turbines, switchgear, and automation equipment for grid expansion and industrial capex.',
    drivers: [
      { factor: 'capex', effect: 1, why: 'power transmission and industrial capex orders' },
      { factor: 'copper', effect: -1, why: 'copper/steel are key input costs' },
    ],
  },
  'Iron & Steel': {
    what: 'Produces flat and long steel products for construction, infrastructure, autos, and engineering.',
    drivers: [
      { factor: 'copper', effect: 1, why: 'proxy for global industrial metal pricing cycle' },
      { factor: 'dxy', effect: -1, why: 'strong dollar historically pressures global commodities' },
      { factor: 'china', effect: -1, why: 'Chinese steel surplus caps domestic prices' },
    ],
  },
  Aluminium: {
    what: 'Integrated miner, smelter, and downstream producer of aluminium and alumina products.',
    drivers: [
      { factor: 'copper', effect: 1, why: 'tracks global base metal complex closely' },
      { factor: 'brent', effect: -1, why: 'energy-intensive smelting costs' },
      { factor: 'dxy', effect: -1, why: 'USD strength pressures LME prices' },
    ],
  },
  'Residential Commercial Projects': {
    what: 'Develops residential apartments, townships, and commercial office/retail assets with presale-driven cash flows.',
    drivers: [
      { factor: 'rates', effect: 1, why: 'lower mortgage rates unlock housing demand' },
      { factor: 'us10y', effect: -1, why: 'rate-sensitive equity duration trade' },
      { factor: 'consumer', effect: 1, why: 'high-income urban absorption' },
    ],
  },
  'Diversified FMCG': {
    what: 'Manufactures and distributes branded staples, personal care, beverages, or tobacco across urban and rural India.',
    drivers: [
      { factor: 'brent', effect: -1, why: 'crude derivatives drive packaging and freight costs' },
      { factor: 'rural', effect: 1, why: 'rural volume recovery lifts topline' },
    ],
  },
  Paints: {
    what: 'Manufactures decorative and industrial coatings sold via large dealer tinting networks.',
    drivers: [
      { factor: 'brent', effect: -1, why: 'titanium dioxide and solvents track crude' },
      { factor: 'consumer', effect: 1, why: 'housing repainting and competitive intensity' },
    ],
  },
  'Civil Construction': {
    what: 'Executes EPC infrastructure contracts spanning roads, metros, bridges, water, power, and hydrocarbon plants.',
    drivers: [
      { factor: 'capex', effect: 1, why: 'public and private infrastructure order inflows' },
      { factor: 'copper', effect: -1, why: 'commodity cost escalation on fixed-price bids' },
    ],
  },
};

export function lookupIndustryProfile(basicIndustry: string | undefined, sector: string) {
  if (basicIndustry && INDUSTRY_PROFILES[basicIndustry]) {
    return INDUSTRY_PROFILES[basicIndustry];
  }
  const bySector: Record<string, { what: string; drivers: MacroDriverDef[] }> = {
    Bank: INDUSTRY_PROFILES['Private Sector Bank'],
    'PSU Bank': INDUSTRY_PROFILES['Public Sector Bank'],
    'Fin Services': INDUSTRY_PROFILES['Non Banking Financial Company (NBFC)'],
    IT: INDUSTRY_PROFILES['Computers - Software & Consulting'],
    Pharma: INDUSTRY_PROFILES['Pharmaceuticals'],
    Auto: INDUSTRY_PROFILES['Passenger Cars & Utility Vehicles'],
    Energy: INDUSTRY_PROFILES['Refineries & Marketing'],
    Metal: INDUSTRY_PROFILES['Iron & Steel'],
    Realty: INDUSTRY_PROFILES['Residential Commercial Projects'],
    FMCG: INDUSTRY_PROFILES['Diversified FMCG'],
    Infra: INDUSTRY_PROFILES['Civil Construction'],
    'Defence & Cap Goods': INDUSTRY_PROFILES['Heavy Electrical Equipment'],
  };
  return (
    bySector[sector] ?? {
      what: `Indian listed business operating in the ${sector} sector.`,
      drivers: [
        { factor: 'spx', effect: 1, why: 'global risk appetite and FII flows' },
        { factor: 'dxy', effect: -1, why: 'strong dollar can trigger EM equity outflows' },
      ],
    }
  );
}
