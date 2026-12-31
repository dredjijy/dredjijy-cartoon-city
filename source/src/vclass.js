// ================================================================ classes of the vehicles of the catalogue (26 Dec 2026): each car of the pack looked at one by one.
// price $, power ch, consumption L (or kWh) / 100 km, seats, trunk L, tank L, electric share; `v`: top speed km/h [least, most powerful], `a`: acceleration
const S = (s) => s.split(' ');
export const VTYPE = {
  cit: ['Citadine', 7000, 16000, 75, 135, 5, 7, 4, 250, 42, 0.3], berl: ['Berline', 14000, 36000, 130, 260, 6.5, 9.5, 5, 450, 58, 0.25], suv: ['SUV', 24000, 62000, 180, 340, 9, 14, 5, 550, 72, 0.2],
  van: ['Utilitaire', 16000, 34000, 130, 210, 9, 13, 3, 3000, 80, 0.15], limo: ['Limousine', 90000, 160000, 320, 480, 18, 25, 6, 400, 95, 0], luxe: ['Berline de luxe', 110000, 260000, 420, 610, 15, 22, 5, 520, 90, 0],
  coupe: ['Coupé sport', 32000, 88000, 220, 360, 11, 17, 4, 300, 62, 0], gt: ['Grand tourisme', 95000, 240000, 380, 560, 16, 24, 2, 220, 80, 0], muscle: ['Muscle car', 48000, 135000, 360, 540, 20, 30, 4, 380, 85, 0],
  coll: ['Voiture de collection', 38000, 110000, 110, 240, 13, 20, 4, 350, 62, 0], hotrod: ['Hot rod', 70000, 150000, 400, 580, 24, 34, 2, 100, 70, 0], buggy: ['Buggy', 14000, 30000, 130, 230, 11, 16, 2, 60, 50, 0], monster: ['Monster truck', 180000, 320000, 700, 950, 60, 85, 2, 300, 240, 0],
  sup: ['Supercar', 260000, 560000, 580, 720, 24, 34, 2, 130, 130, 0], hyper: ['Hypercar', 750000, 1900000, 760, 990, 32, 44, 2, 90, 160, 0], course: ['Voiture de course', 180000, 620000, 1000, 1500, 45, 70, 1, 0, 200, 0],
  pick: ['Pick-up', 24000, 58000, 220, 420, 12, 18, 5, 1000, 90, 0], bus: ['Autobus', 120000, 200000, 320, 450, 38, 50, 45, 2000, 320, 0], bus2: ['Bus à étage', 180000, 250000, 380, 480, 42, 55, 80, 1000, 380, 0],
  scol: ['Bus scolaire', 90000, 130000, 270, 340, 34, 42, 50, 500, 280, 0], semi: ['Semi-remorque', 110000, 180000, 520, 750, 38, 52, 2, 40000, 700, 0], port: ['Camion porteur', 60000, 110000, 300, 450, 26, 36, 3, 15000, 340, 0],
  ord: ['Benne à ordures', 120000, 160000, 340, 440, 48, 62, 3, 12000, 340, 0], food: ['Food-truck', 40000, 70000, 170, 240, 16, 22, 2, 2000, 110, 0], cc: ['Camping-car', 60000, 110000, 180, 250, 14, 19, 4, 1500, 130, 0],
  fourg: ['Fourgon', 30000, 50000, 150, 220, 12, 16, 3, 6000, 90, 0], rem: ['Remorque', 8000, 20000, 0, 0, 0, 0, 0, 3000, 0, 0], pomp: ['Pompiers', 250000, 400000, 400, 560, 42, 55, 6, 2000, 340, 0],
  dep: ['Dépanneuse', 70000, 120000, 300, 420, 24, 32, 2, 1000, 180, 0], tug: ['Tracteur de piste', 30000, 50000, 90, 140, 10, 15, 1, 0, 70, 0], blinde: ['Blindé', 150000, 250000, 380, 560, 38, 55, 8, 500, 260, 0],
  amb: ['Ambulance', 80000, 120000, 190, 260, 14, 19, 4, 1500, 100, 0], police: ['Police', 45000, 80000, 280, 450, 13, 19, 4, 400, 80, 0], tomb: ['Tombereau', 500000, 900000, 1500, 2500, 180, 260, 1, 60000, 2600, 0],
  toupie: ['Toupie béton', 120000, 170000, 380, 480, 42, 56, 2, 8000, 340, 0], benne: ['Camion benne', 90000, 140000, 380, 520, 36, 48, 2, 15000, 340, 0], tract: ['Tracteur', 50000, 120000, 120, 320, 20, 35, 1, 0, 220, 0],
  amph: ['Amphibie', 60000, 100000, 220, 330, 24, 36, 2, 1000, 170, 0], clark: ['Chariot élévateur', 20000, 35000, 40, 80, 5, 7, 1, 0, 30, 1],
  golf: ['Voiturette', 3000, 8000, 5, 8, 6, 8, 2, 100, 12, 1], neige: ['Motoneige', 8000, 15000, 80, 170, 12, 17, 2, 30, 60, 0], moto: ['Moto', 7000, 26000, 70, 215, 5, 8, 2, 20, 24, 0],
  quad: ['Quad', 6000, 12000, 35, 70, 7, 10, 2, 30, 28, 0], motoel: ['Moto électrique', 20000, 40000, 110, 215, 9, 13, 2, 10, 30, 1], scoot: ['Scooter', 2000, 4500, 8, 20, 2.5, 3.5, 2, 25, 12, 0], velo: ['Vélo', 300, 1500, 0, 0, 0, 0, 1, 0, 0, 0] };
// weight of an average vehicle of each class, in tonnes: which breakdown lorry can take it (31 Dec 2026)
export const VTON = { cit: 1.1, berl: 1.5, suv: 2.1, van: 1.9, limo: 2.6, luxe: 2.2, coupe: 1.4, gt: 1.6, muscle: 1.7, coll: 1.3, hotrod: 1.2, buggy: 0.7, monster: 4.8, sup: 1.5, hyper: 1.6, course: 0.9, pick: 2.2, bus: 12, bus2: 14, scol: 10, semi: 16, port: 9, ord: 14, food: 4.5, cc: 3.4, fourg: 3.2, rem: 1.2, pomp: 15, dep: 8, tug: 4, blinde: 9, amb: 3.2, police: 1.7, tomb: 60, toupie: 13, benne: 12, tract: 5, amph: 8, clark: 3, golf: 0.4, neige: 0.25, moto: 0.2, quad: 0.3, motoel: 0.2, scoot: 0.1, velo: 0.02 };
export const vTons = (n, type) => { let h = 7; for (const c of String(n)) h = (h * 31 + c.charCodeAt(0)) % 997; const t = (VTON[type] || 1.5) * (0.9 + 0.2 * h / 997); return t < 1 ? Math.round(t * 100) / 100 : Math.round(t * 10) / 10; };
// what each breakdown lorry can take, in tonnes: the small ones take cars, the flat beds vans, the big wreckers lorries and buses
export const TOWT = { Emergency_016: 2.4, Emergency_013: 3.5, Emergency_007: 3.5, Emergency_004: 5, Emergency_003: 7.5, Emergency_008: 12, Emergency_002: 20 };
// top speed and acceleration: the race cars stay in front of everything else
export const VSPEED = { cit: [104, 122, 0.95], berl: [122, 146, 1.02], suv: [118, 142, 0.95], van: [96, 110, 0.75], limo: [126, 142, 0.85], luxe: [168, 188, 1.25], coupe: [150, 172, 1.22], gt: [178, 198, 1.42], muscle: [158, 182, 1.35], coll: [112, 134, 0.92], hotrod: [142, 162, 1.4], buggy: [98, 114, 1.15], monster: [92, 104, 1.05],
  sup: [204, 220, 1.68], hyper: [224, 242, 1.9], course: [250, 272, 2.15], pick: [114, 138, 0.92], bus: [80, 88, 0.45], bus2: [74, 82, 0.42], scol: [76, 84, 0.45], semi: [84, 94, 0.42], port: [84, 94, 0.48], ord: [68, 76, 0.42], food: [84, 92, 0.6], cc: [92, 104, 0.6], fourg: [96, 108, 0.7], pomp: [96, 108, 0.6], dep: [88, 98, 0.55], tug: [34, 40, 0.6], tract: [36, 46, 0.6], blinde: [84, 94, 0.55],
  amb: [118, 132, 0.95], police: [168, 188, 1.35], tomb: [48, 56, 0.35], toupie: [70, 78, 0.4], benne: [74, 84, 0.42], amph: [64, 74, 0.6], clark: [20, 26, 0.5], golf: [28, 34, 0.55], neige: [88, 104, 1.1], moto: [146, 206, 1.75], quad: [68, 82, 1.05], motoel: [158, 196, 1.85], scoot: [50, 62, 0.85], velo: [26, 30, 0.9] };
const CL = {
  hyper: S('044 049 062 064 074 076 083 084 086 087 090 092 094 097 101 104 108 110 111 121 122 125 130 138 153 156 172 173 174 183 185 191 196 204 217 220 235 243 245 250 260 262'),
  sup: S('045 046 053 059 063 075 078 079 081 088 119 120 123 124 129 135 137 139 142 151 152 157 160 167 169 171 192 206 208 236 241 246 251'),
  gt: S('047 048 050 077 080 082 089 091 112 126 127 128 132 141 155 159 176 180 181 182 184 186 187 193 198 200 205 207 209 210 212 213 218 230 247 253'),
  coupe: S('052 054 061 106 136 143 144 145 147 149 158 163 175 177 179 188 189 190 194 195 197 201 202 203 211 216 222 226 227 228 229 249'),
  muscle: S('051 055 060 065 068 070 071 095 099 100 102 103 113 114 116 117 133 134 148 150 161 162 164 165 178 214 223 233 237 252'),
  coll: S('026 066 067 073 096 105 107 115 118 154 166 168 215 231 263 265 267'), hotrod: S('238 242 254'), buggy: S('234'), luxe: S('072 085'), limo: S('012 057'),
  monster: S('001 002 003 004 005 006 007 008 014'), pick: S('009 010 011 021 022 025 027 032 035 039 040 069 098 219 225 232'), suv: S('015 023 029 030 034 036 038 043 056 109 131 257'), van: S('013 016 017 018 019 020 024 031 037 042'),
  berl: S('033 041 140 199 224'), cit: S('028 058 146 170 221 239 240 244 248 255 256 258 259 261 264 266') };
const OF = new Map(); for (const k in CL) for (const n of CL[k]) OF.set('Car_' + n, k);
export const vClass = (n, cat, t) => OF.get(n) || (cat === 'race' ? 'course' : t);
// the vehicles of the public services are not for sale; the heavy ones need a company; everything else is sold to anyone with the driving licence
export const NOSALE = new Set(['police', 'amb', 'pomp', 'blinde']), PRO = new Set(['bus', 'bus2', 'scol', 'ord', 'dep', 'tug', 'tomb', 'toupie', 'clark', 'semi', 'port', 'benne', 'fourg']);
// former catalogue (before the classes): what a vehicle bought before is worth when it is sold back
const OLD = { cit: [6000, 14000], berl: [12000, 26000], suv: [18000, 34000], van: [15000, 30000], limo: [40000, 90000], sport: [30000, 160000], pick: [18000, 38000], moto: [6000, 20000], scoot: [2000, 4000], fourg: [30000, 50000] };
export const oldPrice = (t, r) => OLD[t] ? Math.round((OLD[t][0] + (OLD[t][1] - OLD[t][0]) * r) / 50) * 50 : null;

// size of the lorries (26 Dec 2026, « comparé aux voitures et au joueur, les camions sont petits »): in the pack a small lorry is shorter than a car (3.75 m against 4 to 4.7 m) and hardly wider.
// Growth of the length and height of each model, judged beside a car (4.3 m) and the player (1.6 m); the width follows up to 2.6 m, so that it keeps to its lane (4 m).
const GROW = { Truck_001: 1.15, Truck_002: 1.15, Truck_003: 1.06, Truck_004: 1.2, Truck_005: 1.2, Truck_006: 1.15, Truck_008: 1.2, Truck_010: 1.2, Truck_019: 1.42, Truck_020: 1.42, // articulated lorries: 11.6 to 16 m
  Truck_021: 1.5, Truck_023: 1.5, Truck_026: 1.4, Truck_028: 1.55, Truck_029: 1.55, Truck_030: 1.59, Truck_022: 1.3, Truck_025: 1.3, // rigid lorries: 6 to 8.2 m; box vans: 5.8 m
  Construction_005: 1.4, Construction_008: 1.55, Construction_002: 1.25, Construction_004: 1.4, Truck_009: 1.35, Construction_007: 1.5, // tippers, mixers, refuse lorries
  Truck_014: 1.2, Truck_027: 1.4, Truck_016: 1.25, Emergency_001: 1.3, Emergency_006: 1.45, // food trucks, camper, fire engines
  Emergency_002: 1.2, Emergency_003: 1.3, Emergency_004: 1.35, Emergency_007: 1.35, Emergency_008: 1.35, Emergency_013: 1.45, Emergency_016: 1.5, // recovery lorries
  Truck_007: 1.15, Truck_012: 1.35, Truck_015: 1.4, Truck_024: 1.5, Truck_011: 1.4, Truck_017: 1.4, Truck_018: 1.4, Truck_013: 1.35 }; // buses: they ran beside lorries of the same size
export const vGrow = (n, w) => { const g = GROW[n] || 1; return [g, g > 1 ? Math.max(1, Math.min(g * 1.2, 2.6 / w)) : 1]; }; // [length and height, width]
export const CITY_GROW = { Truck_A: 1.22, ConcrateTruck: 1.2 }; // the two lorries of the city pack, when they drive (the parked ones keep to their bays)
