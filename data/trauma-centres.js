// UK Major Trauma Centres (MTCs).
// Compiled from NHS England, NHS Scotland, NHS Wales and HSC Northern Ireland
// trauma network listings. Coordinates are approximate (hospital site centre).
// The list changes rarely, but verify against official network pages before
// relying on it: https://www.england.nhs.uk/ (search "major trauma networks").
//
// type: "adult" | "children" | "both"
export const TRAUMA_CENTRES = [
  // North East & Cumbria
  { name: "Royal Victoria Infirmary", town: "Newcastle upon Tyne", lat: 54.9802, lon: -1.6206, type: "both" },
  { name: "James Cook University Hospital", town: "Middlesbrough", lat: 54.5520, lon: -1.2140, type: "adult" },
  // North West
  { name: "Royal Preston Hospital", town: "Preston", lat: 53.7911, lon: -2.7040, type: "adult" },
  { name: "Salford Royal Hospital", town: "Salford", lat: 53.4875, lon: -2.3227, type: "adult" },
  { name: "Manchester Royal Infirmary", town: "Manchester", lat: 53.4627, lon: -2.2262, type: "adult" },
  { name: "Royal Manchester Children's Hospital", town: "Manchester", lat: 53.4620, lon: -2.2280, type: "children" },
  { name: "Aintree University Hospital", town: "Liverpool", lat: 53.4682, lon: -2.9320, type: "adult" },
  { name: "Alder Hey Children's Hospital", town: "Liverpool", lat: 53.4198, lon: -2.8970, type: "children" },
  // Yorkshire & Humber
  { name: "Leeds General Infirmary", town: "Leeds", lat: 53.8020, lon: -1.5520, type: "both" },
  { name: "Northern General Hospital", town: "Sheffield", lat: 53.4093, lon: -1.4570, type: "adult" },
  { name: "Sheffield Children's Hospital", town: "Sheffield", lat: 53.3805, lon: -1.4903, type: "children" },
  { name: "Hull Royal Infirmary", town: "Hull", lat: 53.7445, lon: -0.3580, type: "adult" },
  // Midlands
  { name: "Queen Elizabeth Hospital", town: "Birmingham", lat: 52.4530, lon: -1.9420, type: "adult" },
  { name: "Birmingham Children's Hospital", town: "Birmingham", lat: 52.4845, lon: -1.8940, type: "children" },
  { name: "University Hospital Coventry", town: "Coventry", lat: 52.4210, lon: -1.4410, type: "adult" },
  { name: "Royal Stoke University Hospital", town: "Stoke-on-Trent", lat: 52.9970, lon: -2.2120, type: "both" },
  { name: "Queen's Medical Centre", town: "Nottingham", lat: 52.9440, lon: -1.1860, type: "both" },
  // East of England
  { name: "Addenbrooke's Hospital", town: "Cambridge", lat: 52.1750, lon: 0.1400, type: "both" },
  // London
  { name: "Royal London Hospital", town: "London (Whitechapel)", lat: 51.5185, lon: -0.0590, type: "both" },
  { name: "St Mary's Hospital", town: "London (Paddington)", lat: 51.5172, lon: -0.1740, type: "both" },
  { name: "King's College Hospital", town: "London (Denmark Hill)", lat: 51.4680, lon: -0.0940, type: "both" },
  { name: "St George's Hospital", town: "London (Tooting)", lat: 51.4270, lon: -0.1750, type: "both" },
  // South East & South
  { name: "Royal Sussex County Hospital", town: "Brighton", lat: 50.8190, lon: -0.1180, type: "both" },
  { name: "John Radcliffe Hospital", town: "Oxford", lat: 51.7640, lon: -1.2190, type: "both" },
  { name: "Southampton General Hospital", town: "Southampton", lat: 50.9330, lon: -1.4340, type: "both" },
  // South West
  { name: "Southmead Hospital", town: "Bristol", lat: 51.4950, lon: -2.5920, type: "adult" },
  { name: "Bristol Royal Hospital for Children", town: "Bristol", lat: 51.4580, lon: -2.5970, type: "children" },
  { name: "Derriford Hospital", town: "Plymouth", lat: 50.4160, lon: -4.1130, type: "both" },
  // Scotland
  { name: "Aberdeen Royal Infirmary", town: "Aberdeen", lat: 57.1550, lon: -2.1370, type: "both" },
  { name: "Ninewells Hospital", town: "Dundee", lat: 56.4640, lon: -3.0370, type: "both" },
  { name: "Royal Infirmary of Edinburgh", town: "Edinburgh", lat: 55.9210, lon: -3.1350, type: "both" },
  { name: "Queen Elizabeth University Hospital", town: "Glasgow", lat: 55.8620, lon: -4.3400, type: "both" },
  // Wales
  { name: "Morriston Hospital", town: "Swansea", lat: 51.6830, lon: -3.9320, type: "adult" },
  { name: "Noah's Ark Children's Hospital for Wales", town: "Cardiff", lat: 51.5070, lon: -3.1900, type: "children" },
  // Northern Ireland
  { name: "Royal Victoria Hospital", town: "Belfast", lat: 54.5940, lon: -5.9540, type: "both" },
];
