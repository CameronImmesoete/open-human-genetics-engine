import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const imp = f => import(pathToFileURL(path.join(DIST_DIR, f)).href);

const g25 = await imp('index.js');
const shards = await imp('corpusShards.js');
const ext = await imp('extendedCorpus.js');
const alt = await imp('alternativeModernEras.js');

const DIASPORA_RE =
  /Jewish Diaspora|Medieval Ashkenazi|Romani \(European Diaspora\)|Levantine & Jewish Diaspora/i;

const SCOPES = [
  'europe',
  'mena',
  'south_asia',
  'east_asia',
  'southeast_asia',
  'sub_saharan_africa',
  'americas',
];

const shardCache = Object.fromEntries(
  await Promise.all(SCOPES.map(async s => [s, await shards.loadRegionShard(s)])),
);

function bundleFor(scope, includePeriphery) {
  const list =
    scope === 'global'
      ? SCOPES
      : includePeriphery
        ? [scope, ...g25.getPeripheryScopes(scope)]
        : [scope];
  const anc = new Map();
  const mod = new Map();
  for (const s of list) {
    for (const a of shardCache[s].ancientCohorts) anc.set(a.id, a);
    for (const m of shardCache[s].modernPopulations) mod.set(m.id, m);
  }
  return { extraAncient: [...anc.values()], extraModern: [...mod.values()] };
}

const pgMemo = new Map();
const hybMemo = new Map();

function getPG(epoch, gran, region, scope, periph) {
  const key = `${epoch}|${gran}|${region}|${scope}|${periph ? 1 : 0}`;
  let hit = pgMemo.get(key);
  if (!hit) {
    hit = g25.computePeopleGroupTerritories(epoch, gran, region, {
      worldScope: scope,
      includePeriphery: periph,
      ...bundleFor(scope, periph),
    });
    pgMemo.set(key, hit);
  }
  return hit;
}

function getHYB(epoch, basis, region, gran, scope, periph) {
  const key = `${epoch}|${basis}|${region}|${gran}|${scope}|${periph ? 1 : 0}`;
  let hit = hybMemo.get(key);
  if (!hit) {
    hit = g25.computeHybridTerritoryMap(epoch, basis, region, {
      granularity: gran,
      worldScope: scope,
      includePeriphery: periph,
      adcPenalty: 0.25,
      knownGroupPinning: true,
      ...bundleFor(scope, periph),
    });
    hybMemo.set(key, hit);
  }
  return hit;
}

function sampleCell(grid, lon, lat, isHybrid) {
  const { bounds, cols, rows, landMask } = grid;
  const c = Math.round(((lon - bounds.minLon) / (bounds.maxLon - bounds.minLon)) * (cols - 1));
  const r = Math.round(((bounds.maxLat - lat) / (bounds.maxLat - bounds.minLat)) * (rows - 1));
  if (c < 0 || c >= cols || r < 0 || r >= rows) return null;
  const i = r * cols + c;
  if (landMask[i] === 0) return null;
  if (isHybrid) {
    const p = grid.primaryIdx[i];
    if (p < 0) return null;
    const s = grid.secondaryIdx[i];
    return {
      primary: grid.groupKeys[p],
      secondary: s >= 0 ? grid.groupKeys[s] : null,
      isHybrid: grid.isHybridGrid[i] === 1,
    };
  }
  const g = grid.groupIndexGrid[i];
  return g >= 0 ? { primary: grid.groups[g].key, secondary: null, isHybrid: false } : null;
}

function meanVector(list) {
  const out = new Array(25).fill(0);
  for (const c of list) {
    for (let k = 0; k < 25; k++) out[k] += c.coords[k];
  }
  for (let k = 0; k < 25; k++) out[k] /= list.length;
  return out;
}

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function relLum(hex) {
  const c = hexToRgb(hex).map(v => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contrastRatio(a, b) {
  const l1 = relLum(a);
  const l2 = relLum(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
function rgbToLab(hex) {
  const [r, g, b] = hexToRgb(hex).map(v => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  const x = (r * 0.4124564 + g * 0.3575761 + b * 0.1804375) / 0.95047;
  const y = (r * 0.2126729 + g * 0.7151522 + b * 0.072175) / 1.0;
  const z = (r * 0.0193339 + g * 0.119192 + b * 0.9503041) / 1.08883;
  const f = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
function deltaE2000(h1, h2) {
  const [L1, a1, b1] = rgbToLab(h1);
  const [L2, a2, b2] = rgbToLab(h2);
  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cm = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Math.pow(Cm, 7) / (Math.pow(Cm, 7) + Math.pow(25, 7))));
  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);
  const hp = (bv, ap) => (ap === 0 && bv === 0 ? 0 : ((Math.atan2(bv, ap) * 180) / Math.PI + 360) % 360);
  const h1p = hp(b1, a1p);
  const h2p = hp(b2, a2p);
  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) {
    dhp = h2p - h1p;
    if (dhp > 180) dhp -= 360;
    if (dhp < -180) dhp += 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp * Math.PI) / 360);
  const Lmp = (L1 + L2) / 2;
  const Cmp = (C1p + C2p) / 2;
  let hmp = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) > 180) hmp += h1p + h2p < 360 ? 360 : -360;
    hmp /= 2;
  }
  const T =
    1 -
    0.17 * Math.cos(((hmp - 30) * Math.PI) / 180) +
    0.24 * Math.cos(((2 * hmp) * Math.PI) / 180) +
    0.32 * Math.cos(((3 * hmp + 6) * Math.PI) / 180) -
    0.2 * Math.cos(((4 * hmp - 63) * Math.PI) / 180);
  const dTh = 30 * Math.exp(-Math.pow((hmp - 275) / 25, 2));
  const RC = 2 * Math.sqrt(Math.pow(Cmp, 7) / (Math.pow(Cmp, 7) + Math.pow(25, 7)));
  const SL = 1 + (0.015 * Math.pow(Lmp - 50, 2)) / Math.sqrt(20 + Math.pow(Lmp - 50, 2));
  const SC = 1 + 0.045 * Cmp;
  const SH = 1 + 0.015 * Cmp * T;
  const RT = -Math.sin((2 * dTh * Math.PI) / 180) * RC;
  return Math.sqrt(
    Math.pow(dLp / SL, 2) +
      Math.pow(dCp / SC, 2) +
      Math.pow(dHp / SH, 2) +
      RT * (dCp / SC) * (dHp / SH),
  );
}

// Canonical 188 Global Country & Historical Province Checkpoints [id, name, country, macroRegion, lon, lat]
const GLOBAL_CHECKPOINTS = [["eu_de_north","North Germany (Hamburg)","Germany","europe",9.99,53.55],["eu_de_central","Central Germany (Erfurt)","Germany","europe",11.03,50.98],["eu_de_west","West Germany (Cologne)","Germany","europe",6.96,50.94],["eu_de_rhineland","Central-West Germany (Frankfurt)","Germany","europe",8.68,50.11],["eu_de_south","South Germany (Munich/Bavaria)","Germany","europe",11.58,48.14],["eu_de_east","East Germany (Berlin/Brandenburg)","Germany","europe",13.4,52.52],["eu_de_franconia","Franconia (Nuremberg)","Germany","europe",11.08,49.45],["eu_rs_belgrade","North/Central Serbia (Belgrade)","Serbia","europe",20.45,44.82],["eu_rs_south","Southern Serbia (Nis)","Serbia","europe",21.9,43.32],["eu_rs_vojvodina","Vojvodina Serbia (Novi Sad)","Serbia","europe",19.83,45.25],["eu_al_tirana","Albania (Tirana)","Albania","europe",19.82,41.33],["eu_ba_sarajevo","Bosnia (Sarajevo)","Bosnia","europe",18.41,43.86],["eu_hr_zagreb","Croatia (Zagreb)","Croatia","europe",15.98,45.81],["eu_me_podgorica","Montenegro (Podgorica)","Montenegro","europe",19.26,42.44],["eu_mk_skopje","North Macedonia (Skopje)","North Macedonia","europe",21.43,42],["eu_bg_sofia","Bulgaria (Sofia)","Bulgaria","europe",23.32,42.7],["eu_bg_plovdiv","East Bulgaria (Plovdiv)","Bulgaria","europe",24.75,42.14],["eu_ro_bucharest","Romania (Bucharest)","Romania","europe",26.1,44.43],["eu_ro_cluj","Transylvania (Cluj)","Romania","europe",23.6,46.77],["eu_gr_athens","Greece (Athens)","Greece","europe",23.73,37.98],["eu_gr_thessaloniki","North Greece (Thessaloniki)","Greece","europe",22.94,40.64],["eu_hu_budapest","Hungary (Budapest)","Hungary","europe",19.04,47.5],["eu_si_ljubljana","Slovenia (Ljubljana)","Slovenia","europe",14.51,46.06],["eu_at_vienna","Austria (Vienna)","Austria","europe",16.37,48.21],["eu_ch_zurich","Switzerland (Zurich)","Switzerland","europe",8.54,47.37],["eu_cz_prague","Czechia (Prague)","Czechia","europe",14.44,50.08],["eu_sk_bratislava","Slovakia (Kosice/Central)","Slovakia","europe",19.6,48.7],["eu_pl_west","West Poland (Poznan)","Poland","europe",16.93,52.41],["eu_pl_central","Central Poland (Warsaw)","Poland","europe",21.01,52.23],["eu_pl_south","South Poland (Krakow)","Poland","europe",19.94,50.06],["eu_ua_kyiv","Ukraine (Kyiv)","Ukraine","europe",30.52,50.45],["eu_by_minsk","Belarus (Minsk)","Belarus","europe",27.57,53.9],["eu_ru_moscow","Russia (Moscow)","Russia","europe",37.62,55.76],["eu_lt_vilnius","Baltics (Lithuania/Latvia)","Lithuania","europe",24.5,55.8],["eu_fr_north","North France (Paris)","France","europe",2.35,48.86],["eu_fr_south","South France (Toulouse/Lyon)","France","europe",3.5,44.5],["eu_fr_brittany","Brittany (Rennes)","France","europe",-2,48.11],["eu_be_flanders","Flanders (Ghent/Bruges)","Belgium","europe",3.5,51.05],["eu_nl_amsterdam","Netherlands (Utrecht)","Netherlands","europe",5.12,52.09],["eu_es_castile","Central Spain (Madrid/Castile)","Spain","europe",-3.7,40.42],["eu_es_catalonia","Catalonia (Barcelona/Tarrega)","Spain","europe",1.5,41.65],["eu_es_andalusia","Andalusia (Seville)","Spain","europe",-5.5,37.4],["eu_es_basque","Basque Country (Bilbao)","Spain","europe",-2.67,42.85],["eu_pt_lisbon","Portugal (Lisbon)","Portugal","europe",-8.6,39.5],["eu_it_north","North Italy (Milan/Bologna)","Italy","europe",10.5,45],["eu_it_central","Central Italy (Rome)","Italy","europe",12.5,41.9],["eu_it_south","South Italy (Naples/Sicily)","Italy","europe",14.5,38],["eu_it_sardinia","Sardinia","Italy","europe",9,40.1],["eu_gb_london","SE England (London/Cambridge)","United Kingdom","europe",0.12,52],["eu_gb_midlands","West Midlands England (Birmingham)","United Kingdom","europe",-1.7,52.44],["eu_gb_sw","SW England (Devon)","United Kingdom","europe",-3.53,50.72],["eu_gb_wales","Wales (Cardiff/Mid-Wales)","United Kingdom","europe",-3.7,52.2],["eu_gb_scotland","Scotland (Edinburgh/Highlands)","United Kingdom","europe",-4,56.5],["eu_ie_dublin","Ireland (Dublin/Midlands)","Ireland","europe",-7.5,53.3],["eu_dk_copenhagen","Denmark (Jutland/Zealand)","Denmark","europe",10,56],["eu_no_oslo","Norway (Oslo/South Norway)","Norway","europe",10.75,59.91],["eu_se_stockholm","Sweden (Uppsala/Central)","Sweden","europe",16.5,59.3],["eu_fi_helsinki","Finland (Helsinki/Tampere)","Finland","europe",24.94,61.5],["eu_ee_tallinn","Estonia (Tallinn)","Estonia","europe",25,59],["eu_is_iceland","Iceland","Iceland","europe",-19,64.8],["mn_tr_west","West Anatolia (Izmir/Bursa)","Turkey","mena",28.5,39.5],["mn_tr_central","Central Anatolia (Ankara)","Turkey","mena",32.86,39.93],["mn_tr_east","East Anatolia (Erzurum/Van)","Turkey","mena",41.27,39.5],["mn_ge_tbilisi","Georgia (Tbilisi)","Georgia","mena",44.78,41.72],["mn_am_yerevan","Armenia (Yerevan)","Armenia","mena",44.51,40.18],["mn_az_baku","Azerbaijan (Baku)","Azerbaijan","mena",48.5,40.4],["mn_ru_ncaucasus","North Caucasus (Dagestan/Chechnya)","Russia","mena",46,43],["mn_lb_beirut","Lebanon (Beirut)","Lebanon","mena",35.5,33.89],["mn_sy_damascus","Syria (Damascus/Aleppo)","Syria","mena",36.8,34.8],["mn_ps_jerusalem","Palestine/Israel (Jerusalem)","Palestine/Israel","mena",35.22,31.78],["mn_jo_amman","Jordan (Amman)","Jordan","mena",35.93,31.95],["mn_iq_baghdad","Iraq (Baghdad)","Iraq","mena",44.36,33.31],["mn_iq_mosul","North Iraq (Mosul/Kurdistan)","Iraq","mena",43.13,36.34],["mn_ir_tehran","Iran (Tehran)","Iran","mena",51.39,35.69],["mn_ir_shiraz","South Iran (Shiraz/Fars)","Iran","mena",52.53,29.59],["mn_ir_khorasan","East Iran (Mashhad)","Iran","mena",59.6,36.29],["mn_af_kabul","Afghanistan (Kabul)","Afghanistan","mena",69.17,34.53],["mn_uz_bukhara","Uzbekistan (Bukhara/Samarkand)","Uzbekistan","mena",64.4,39.8],["mn_sa_riyadh","Saudi Arabia (Riyadh)","Saudi Arabia","mena",46.72,24.71],["mn_ye_sanaa","Yemen (Sanaa)","Yemen","mena",44.21,15.35],["mn_om_muscat","Oman/UAE (Muscat)","Oman","mena",57.5,23],["mn_eg_cairo","Egypt (Cairo/Nile Delta)","Egypt","mena",31.24,30.04],["mn_eg_luxor","Upper Egypt (Luxor)","Egypt","mena",32.64,25.69],["mn_ly_tripoli","Libya (Tripoli)","Libya","mena",13.19,32.89],["mn_tn_tunis","Tunisia (Tunis)","Tunisia","mena",10.18,36.8],["mn_dz_algiers","Algeria (Algiers)","Algeria","mena",3.06,36.75],["mn_ma_fez","Morocco (Fez/Rabat)","Morocco","mena",-5,34.03],["mn_ma_marrakech","South Morocco (Marrakech)","Morocco","mena",-8,31.63],["mn_cy_nicosia","Cyprus","Cyprus","mena",33.38,35.19],["mn_tm_ashgabat","Turkmenistan (Ashgabat/Merv)","Turkmenistan","mena",58.38,37.96],["sa_pk_lahore","Pakistan Punjab (Lahore)","Pakistan","south_asia",74.35,31.55],["sa_pk_peshawar","NW Pakistan (Swat/Peshawar)","Pakistan","south_asia",72.3,34.8],["sa_pk_karachi","Sindh/Balochistan (Karachi/Quetta)","Pakistan","south_asia",68,26.5],["sa_in_delhi","North India (Delhi/Haryana)","India","south_asia",77.21,28.61],["sa_in_jaipur","Rajasthan (Jaipur)","India","south_asia",75.79,26.91],["sa_in_lucknow","Gangetic Plain (Lucknow/UP)","India","south_asia",80.95,26.85],["sa_in_patna","Bihar (Patna)","India","south_asia",85.14,25.59],["sa_in_kolkata","West Bengal (Kolkata)","India","south_asia",88.36,22.57],["sa_bd_dhaka","Bangladesh (Dhaka)","Bangladesh","south_asia",90.41,23.81],["sa_in_ahmedabad","Gujarat (Ahmedabad)","India","south_asia",72.57,23.02],["sa_in_mumbai","Maharashtra (Mumbai/Pune)","India","south_asia",73.86,18.52],["sa_in_nagpur","Central India (Nagpur)","India","south_asia",79.09,21.15],["sa_in_hyderabad","Deccan (Hyderabad/Telangana)","India","south_asia",78.49,17.39],["sa_in_bengaluru","Karnataka (Bengaluru)","India","south_asia",77.59,12.97],["sa_in_chennai","Tamil Nadu (Chennai/Madurai)","India","south_asia",79.5,11.5],["sa_in_kochi","Kerala (Kochi)","India","south_asia",76.27,9.93],["sa_lk_colombo","Sri Lanka (Colombo/Kandy)","Sri Lanka","south_asia",80.5,7.5],["sa_np_kathmandu","Nepal (Kathmandu/Mustang)","Nepal","south_asia",85.32,27.72],["sa_in_kashmir","Kashmir/Ladakh (Srinagar)","India","south_asia",74.8,34.08],["sa_in_assam","NE India (Assam/Guwahati)","India","south_asia",91.74,26.14],["ea_cn_beijing","North China (Beijing)","China","east_asia",116.4,39.9],["ea_cn_xian","Central Plains China (Xian)","China","east_asia",108.94,34.34],["ea_cn_shanghai","East China (Shanghai/Nanjing)","China","east_asia",119.5,31.5],["ea_cn_guangzhou","South China (Guangzhou/Fujian)","China","east_asia",113.26,23.13],["ea_cn_chengdu","SW China (Chengdu/Sichuan)","China","east_asia",104.07,30.67],["ea_cn_kunming","Yunnan (Kunming)","China","east_asia",102.71,25.04],["ea_cn_harbin","NE China (Manchuria/Harbin)","China","east_asia",126.64,45.75],["ea_cn_lhasa","Tibet (Lhasa)","China","east_asia",91.13,29.65],["ea_cn_urumqi","Xinjiang (Urumqi/Tarim)","China","east_asia",87.62,43.83],["ea_cn_lanzhou","Gansu Hexi Corridor (Lanzhou)","China","east_asia",103.83,36.06],["ea_tw_taipei","Taiwan (Taipei)","Taiwan","east_asia",121,23.8],["ea_kr_seoul","Korea (Seoul)","South Korea","east_asia",127,37.55],["ea_jp_tokyo","Central Japan (Tokyo/Kyoto)","Japan","east_asia",137,35.5],["ea_jp_hokkaido","North Japan (Hokkaido)","Japan","east_asia",142.5,43.5],["ea_mn_ub","Mongolia (Ulaanbaatar)","Mongolia","east_asia",106.91,47.92],["ea_kz_almaty","SE Kazakhstan (Almaty)","Kazakhstan","east_asia",76.95,43.24],["ea_kz_astana","North Kazakhstan (Astana)","Kazakhstan","east_asia",71.43,51.17],["ea_kg_bishkek","Kyrgyzstan (Bishkek)","Kyrgyzstan","east_asia",74.59,42.87],["ea_ru_novosibirsk","West Siberia (Novosibirsk/Altai)","Russia","east_asia",83,54],["ea_ru_irkutsk","Baikal Siberia (Irkutsk/Buryatia)","Russia","east_asia",105,53],["ea_ru_yakutsk","East Siberia (Yakutia/Amur)","Russia","east_asia",130,54],["ea_tj_dushanbe","Tajikistan (Dushanbe/Pamir)","Tajikistan","east_asia",69.5,38.55],["ea_cn_qinghai","Qinghai (Xining)","China","east_asia",101.77,36.62],["ea_cn_innermong","Inner Mongolia (Hohhot)","China","east_asia",111.67,40.82],["se_vn_hanoi","North Vietnam (Hanoi)","Vietnam","southeast_asia",105.85,21.03],["se_vn_hcmc","South Vietnam (Ho Chi Minh)","Vietnam","southeast_asia",106.7,10.82],["se_th_bangkok","Thailand (Bangkok/Chiang Mai)","Thailand","southeast_asia",100.5,15],["se_kh_phnompenh","Cambodia (Phnom Penh)","Cambodia","southeast_asia",104.92,11.56],["se_la_vientiane","Laos (Vientiane)","Laos","southeast_asia",102.63,17.97],["se_mm_yangon","Myanmar (Mandalay/Yangon)","Myanmar","southeast_asia",96.1,19.5],["se_my_kl","Peninsular Malaysia (KL)","Malaysia","southeast_asia",101.69,3.14],["se_id_sumatra","Sumatra (Padang/Palembang)","Indonesia","southeast_asia",102.5,-1.5],["se_id_java","Java (Jakarta/Yogyakarta)","Indonesia","southeast_asia",110.36,-7.5],["se_id_borneo","Borneo (Kalimantan/Sarawak)","Indonesia/Malaysia","southeast_asia",114.5,0.5],["se_id_sulawesi","Sulawesi (Makassar)","Indonesia","southeast_asia",120,-3],["se_ph_manila","Philippines (Luzon)","Philippines","southeast_asia",121,14.6],["se_pg_portmoresby","Papua New Guinea (Highlands)","Papua New Guinea","southeast_asia",144,-6],["se_au_sydney","SE Australia (Sydney/NSW)","Australia","southeast_asia",148,-33],["se_au_darwin","North Australia (NT)","Australia","southeast_asia",132,-15],["se_au_perth","West Australia (Perth)","Australia","southeast_asia",117,-30],["se_vu_vanuatu","Vanuatu/Melanesia","Vanuatu","southeast_asia",168.3,-17.7],["se_fj_fiji","Fiji","Fiji","southeast_asia",178,-17.8],["af_sn_dakar","Senegal/Gambia","Senegal","sub_saharan_africa",-15.5,14.5],["af_ml_bamako","Mali (Bamako)","Mali","sub_saharan_africa",-8,12.65],["af_gh_accra","Ghana (Accra/Kumasi)","Ghana","sub_saharan_africa",-1.5,6.7],["af_ng_lagos","Nigeria (Yoruba/Igbo)","Nigeria","sub_saharan_africa",5.5,7.5],["af_cm_yaounde","Cameroon (Yaounde)","Cameroon","sub_saharan_africa",11.52,3.87],["af_cd_kinshasa","DR Congo (Kinshasa/Congo Basin)","DR Congo","sub_saharan_africa",18,-2],["af_sd_khartoum","Sudan/Nubia (Khartoum)","Sudan","sub_saharan_africa",32.56,15.5],["af_et_addis","Ethiopia (Addis Ababa)","Ethiopia","sub_saharan_africa",38.74,9.03],["af_so_mogadishu","Somalia (Mogadishu)","Somalia","sub_saharan_africa",45.32,2.05],["af_ke_nairobi","Kenya (Nairobi)","Kenya","sub_saharan_africa",36.82,-1.29],["af_ug_kampala","Uganda (Kampala)","Uganda","sub_saharan_africa",32.58,0.35],["af_tz_dodoma","Tanzania (Dodoma/Swahili)","Tanzania","sub_saharan_africa",35.75,-6.17],["af_ao_luanda","Angola (Luanda/Central)","Angola","sub_saharan_africa",15.5,-11],["af_zm_lusaka","Zambia (Lusaka)","Zambia","sub_saharan_africa",28.28,-15.42],["af_zw_harare","Zimbabwe (Harare)","Zimbabwe","sub_saharan_africa",31.05,-17.83],["af_bw_gaborone","Botswana (Kalahari)","Botswana","sub_saharan_africa",23.5,-22.5],["af_za_joburg","South Africa (Johannesburg/Natal)","South Africa","sub_saharan_africa",28.05,-26.2],["af_mg_tana","Madagascar (Antananarivo)","Madagascar","sub_saharan_africa",47.5,-18.9],["am_us_alaska","Alaska (Interior/Anchorage)","USA","americas",-149.9,61.22],["am_ca_ontario","Eastern Canada (Ontario/Quebec)","Canada","americas",-79.38,45.5],["am_us_california","California (Central Valley)","USA","americas",-120.5,36.7],["am_us_southwest","US Southwest (New Mexico/Chaco)","USA","americas",-107,35.5],["am_mx_central","Central Mexico (Mexico City)","Mexico","americas",-99.13,19.43],["am_mx_yucatan","Yucatan/Guatemala (Maya)","Mexico/Guatemala","americas",-89.5,17.5],["am_cu_cuba","Caribbean (Cuba/Hispaniola)","Cuba/Dominican Rep","americas",-72,19],["am_pa_panama","Panama/Central America","Panama","americas",-80,8.5],["am_co_bogota","Colombia (Bogota/Andes)","Colombia","americas",-74.07,4.71],["am_ec_quito","Ecuador (Quito)","Ecuador","americas",-78.47,-0.18],["am_pe_cusco","Peru (Cusco/Lima)","Peru","americas",-73,-13.5],["am_bo_lapaz","Bolivia (La Paz/Altiplano)","Bolivia","americas",-68.15,-16.5],["am_br_amazon","Brazil Amazon (Manaus)","Brazil","americas",-60,-3.5],["am_br_coast","Brazil Coast (Rio/Bahia)","Brazil","americas",-43.5,-18],["am_cl_santiago","Central Chile (Santiago)","Chile","americas",-70.65,-33.45],["am_ar_pampas","Argentina (Pampas/Patagonia)","Argentina","americas",-64,-38],["am_ca_west","West Canada (British Columbia)","Canada","americas",-124,53],["am_us_plains","US Plains/Midwest","USA","americas",-96,41]].map(
  ([id, name, country, macroRegion, lon, lat]) => ({ id, name, country, macroRegion, lon, lat }),
);

const CHECKED_CP_IDS = [
  'eu_es_castile',
  'eu_pl_west',
  'eu_pl_south',
  'mn_tr_east',
  'ea_cn_xian',
  'ea_cn_harbin',
  'se_vn_hanoi',
  'eu_gr_thessaloniki',
];

function checkCheckpointP0(cp, primary, epoch, basis) {
  if (DIASPORA_RE.test(primary)) return `DIASPORA_HIJACK:${primary}`;
  if (cp.country === 'Germany' && /Ashkenazi|Jewish|Baltic/i.test(primary)) {
    return `GERMANY_MISLABELED:${primary}`;
  }
  if (
    cp.country === 'United Kingdom' &&
    epoch === 'medieval' &&
    /Iberian|Ashkenazi|Jewish|French|Finnic|Slavic/i.test(primary)
  ) {
    return `UK_MISLABELED:${primary}`;
  }
  if (
    cp.country === 'Serbia' &&
    /Albanian|Low Countries|Italian & Sicilian/i.test(primary)
  ) {
    return `SERBIA_MISLABELED:${primary}`;
  }
  if (cp.id === 'eu_es_castile' && epoch === 'iron_age' && /Punic|Levantine/i.test(primary)) {
    return `MADRID_IA_PUNIC:${primary}`;
  }
  if (
    (cp.country === 'Denmark' || cp.country === 'Norway' || cp.id === 'eu_pl_west') &&
    basis === 'modern' &&
    /Celtic & Insular/i.test(primary)
  ) {
    return `NORDIC_OR_POLAND_CELTIC:${primary}`;
  }
  if (cp.id === 'eu_pl_south' && epoch === 'iron_age' && basis === 'iron_age' && /Continental Celtic/i.test(primary)) {
    return `KRAKOW_IA_CELTIC:${primary}`;
  }
  if (cp.id === 'eu_pl_west' && epoch === 'copper_bronze' && /Iberian Argaric BA/i.test(primary)) {
    return `POLAND_CB_IBERIAN:${primary}`;
  }
  if (cp.id === 'mn_tr_east' && epoch === 'modern' && /Hellenic/i.test(primary)) {
    return `EAST_ANATOLIA_GREEK:${primary}`;
  }
  if (
    (cp.country === 'Iran' || cp.country === 'Turkmenistan' || cp.country === 'Uzbekistan') &&
    epoch === 'medieval' &&
    /Slavic|Rus/i.test(primary)
  ) {
    return `CENTRAL_ASIA_SLAVIC:${primary}`;
  }
  if (cp.country === 'Japan' && basis === 'iron_age' && /Han|Gansu/i.test(primary)) {
    return `JAPAN_HAN:${primary}`;
  }
  if (cp.id === 'ea_cn_xian' || cp.id === 'ea_cn_harbin') {
    if (epoch === 'modern' && /Sino-Muslim|Hui|Dungan/i.test(primary)) {
      return `CHINA_HUI_HIJACK:${primary}`;
    }
  }
  if (cp.id === 'se_vn_hanoi' && epoch === 'modern' && basis === 'modern' && /^Sinitic$/i.test(primary)) {
    return `HANOI_SINITIC:${primary}`;
  }
  if (cp.id === 'eu_gr_thessaloniki' && epoch === 'modern' && basis === 'modern' && /South Slavic/i.test(primary)) {
    return `THESSALONIKI_SLAVIC:${primary}`;
  }
  return null;
}

describe('M66 & M68 Permanent Fail-Closed Territory Plausibility, Anti-Hijack, Dot-to-Surface, Corner-Grab & 3-Axis Taxonomy Oracle (v2.3.0)', () => {
  const suiteStart = performance.now();

  it('G1: enforces 0 diaspora enclave territory cells or halo labels across all 8 regions x 5 epochs + 1900/2026 x both periphery states while preserving queryable cohorts', () => {
    const regions = [...SCOPES.map(s => [s, s]), ['world', 'global']];
    const epochs = ['copper_bronze', 'iron_age', 'migration', 'medieval', 'modern'];
    const violations = [];
    for (const [region, scope] of regions) {
      for (const periph of scope === 'global' ? [false] : [false, true]) {
        const sh = bundleFor(scope, periph);
        for (const epoch of epochs) {
          for (const gran of ['parent', 'subgroup']) {
            const pg = getPG(epoch, gran, region, scope, periph);
            for (const grp of pg.groups) {
              if (grp.cellCount > 0 && DIASPORA_RE.test(grp.key)) {
                violations.push(`PG:${region}/${epoch}/${gran}/p=${periph}:${grp.key}(${grp.cellCount})`);
              }
            }
          }
        }
        for (const [ep, basis] of [
          ['medieval', 'medieval'],
          ['medieval', 'modern'],
          ['migration', 'modern'],
          ['modern', 'medieval'],
          ['modern', 'modern'],
        ]) {
          const hyb = getHYB(ep, basis, region, 'subgroup', scope, periph);
          for (const grp of hyb.groups) {
            if (grp.totalCellCount > 0 && DIASPORA_RE.test(grp.key)) {
              violations.push(`HYB:${region}/${ep}x${basis}/p=${periph}:${grp.key}(${grp.totalCellCount})`);
            }
          }
          for (const lbl of hyb.labels) {
            if (lbl.cellCount > 0 && DIASPORA_RE.test(lbl.label)) {
              violations.push(`LBL:${region}/${ep}x${basis}/p=${periph}:${lbl.label}`);
            }
          }
        }
        for (const era of ['modern_1900', 'modern_2026']) {
          const eraPops = alt.buildAlternativeModernPopulations(era, g25.MODERN_POPULATIONS);
          const pg = g25.computePeopleGroupTerritories('modern', 'subgroup', region, {
            worldScope: scope,
            includePeriphery: periph,
            populations: eraPops,
            extraModern: sh.extraModern,
            ...(region !== 'europe' && region !== 'mena' ? { gridSize: { cols: 96, rows: 64 } } : {}),
          });
          for (const grp of pg.groups) {
            if (grp.cellCount > 0 && DIASPORA_RE.test(grp.key)) {
              violations.push(`ALT:${era}/${region}/p=${periph}:${grp.key}(${grp.cellCount})`);
            }
          }
        }
      }
    }
    assert.deepEqual(violations, []);

    // Hui/Dungan dispersed enclaves must not hijack Xi'an or Harbin
    for (const periph of [false, true]) {
      const pg = getPG('modern', 'subgroup', 'east_asia', 'east_asia', periph);
      assert.equal(sampleCell(pg, 108.94, 34.34, false)?.primary, 'Northern Sinitic');
      assert.equal(sampleCell(pg, 126.64, 45.75, false)?.primary, 'Northern Sinitic');
    }

    // All quarantined enclaves remain 100% inspectable in corpus tables
    const ancIds = new Set(ext.ALL_ANCIENT_COHORTS.map(c => c.id));
    const modIds = new Set(ext.ALL_MODERN_POPULATIONS.map(m => m.id));
    for (const id of ['med_jew_de_erfurt', 'med_jew_es_tarrega', 'x_med_england_high_medieval_tzarfati_jew_norwich']) {
      assert.ok(ancIds.has(id), `Diaspora ancient cohort ${id} must stay inspectable in corpus`);
    }
    for (const id of ['mod_ashkenazi_poland', 'xmod_bukharian_jew', 'xmod_roma_kosovo', 'xmod_afrikaner']) {
      assert.ok(modIds.has(id), `Diaspora modern cohort ${id} must stay inspectable in corpus`);
    }

    // C-7: modern x medieval (even with knownGroupPinning: false) must never emit Medieval Ashkenazi & Sephardic
    const euNoPin = g25.computeHybridTerritoryMap('modern', 'medieval', 'europe', {
      granularity: 'subgroup',
      worldScope: 'europe',
      includePeriphery: false,
      adcPenalty: 0.25,
      knownGroupPinning: false,
      ...bundleFor('europe', false),
    });
    assert.equal(
      euNoPin.groups.some(g => g.totalCellCount > 0 && DIASPORA_RE.test(g.key)),
      false,
      'modern x medieval with knownGroupPinning: false must emit 0 diaspora cells',
    );
  });

  it('G2: enforces corpus geocoding sanity, zero swapped coordinates, and zero misclassified Uralic/Low-Countries/Finnic/Caucasus/Jomon cohorts', () => {
    const byId = new Map(ext.ALL_ANCIENT_COHORTS.map(c => [c.id, c]));
    const modById = new Map(ext.ALL_MODERN_POPULATIONS.map(m => [m.id, m]));

    // 1. Gorokhovets lat/lon swap fixed (Russia, not Turkmenistan)
    const gor = byId.get('a17_med_eu_767');
    assert.ok(gor && gor.lat >= 54.0 && gor.lon <= 46.0, 'a17_med_eu_767 Gorokhovets must be in European Russia');

    // 2. Norwich fixed (East Anglia, not Birmingham)
    const nor = byId.get('x_med_england_high_medieval_tzarfati_jew_norwich');
    assert.ok(nor && nor.lon > 1.0 && nor.lat > 52.5, 'Norwich Jewish burial must be at Norwich (1.30, 52.63)');

    // 3. All 6 Balearic cohorts in Balearic Islands (not Madrid) + 2 Malaga IA cohorts in Andalusia (not Cuenca)
    for (const c of ext.ALL_ANCIENT_COHORTS) {
      if (/ibiza|formentera|mallorca|menorca/i.test(c.display)) {
        assert.ok(c.lon > 0.5, `${c.id} must be in Balearic Islands, not Madrid (${c.lon})`);
      }
    }
    for (const id of ['a17_iro_eu_1027', 'a17_iro_eu_1028']) {
      const mal = byId.get(id);
      assert.ok(mal && mal.lat < 37.5 && mal.lon < -4.0, `${id} must be geocoded in Malaga, Andalusia`);
    }

    // 4. Kosovo Albanian country attribution + authentic SE Serbia geocoding
    assert.equal(modById.get('m17_serbia_eu_428')?.country, 'Kosovo');
    assert.ok((modById.get('xmod_serb_south_east')?.lon ?? 0) >= 21.5);

    // 5. Zero Uralic/Tarand cohorts inside Iron Age Early Slavic
    for (const c of ext.ALL_ANCIENT_COHORTS) {
      if (c.epoch === 'iron_age' && c.subgroup === 'Early Slavic') {
        assert.equal(
          /ivanovo|ryazanoka|tarandgraves|semiluk/i.test(`${c.id} ${c.display}`),
          false,
          `${c.id} is Uralic/Finnic, not Iron Age Early Slavic`,
        );
      }
    }

    // 6. Zero non-Benelux active cohorts in Medieval Low Countries, zero Viking outliers in Medieval Finnic, zero North African in Caucasus BA/IA
    for (const c of ext.ALL_ANCIENT_COHORTS) {
      if (c.models.length > 0 && c.subgroup === 'Medieval Low Countries') {
        assert.ok(
          c.lon >= 2.0 && c.lon <= 8.0 && c.lat >= 49.0 && c.lat <= 54.0,
          `Active Medieval Low Countries cohort ${c.id} outside Benelux (${c.lon}, ${c.lat})`,
        );
      }
      if (c.models.length > 0 && c.subgroup === 'Medieval Finnic') {
        assert.ok(
          c.lon >= 20.0 && c.lat >= 55.0,
          `Non-Finno-Baltic/NW-Russia Medieval Finnic cohort ${c.id} still active (${c.lon}, ${c.lat})`,
        );
      }
      if (/Caucasian (?:BA|IA)/.test(c.parentGroup)) {
        assert.equal(/north african profile/i.test(c.display), false, `North African outlier ${c.id} inside ${c.parentGroup}`);
      }
    }

    // 7. Final Jomon moved out of Yayoi Japan; Serbia Bulevar Evrope moved out of Medieval Italian & Sicilian; exotic outliers quarantined
    assert.equal(byId.get('a17_iro_ea_645')?.epoch, 'copper_bronze');
    assert.equal(byId.get('a17_iro_ea_681')?.epoch, 'copper_bronze');
    assert.notEqual(byId.get('a17_med_eu_803')?.subgroup, 'Medieval Italian & Sicilian');
    for (const id of [
      'a17_iro_eu_964',
      'a17_cop_eu_1435',
      'x_mig_germany_late_antiquity_early_medieval_t_8',
      'x_mig_croatia_late_antiquity_sisak_east_med_wester',
    ]) {
      const c = byId.get(id);
      assert.ok(c && c.models.length === 0 && g25.isMinorityDiasporaEnclave(c), `Exotic outlier ${id} must be quarantined`);
    }

    // 8. East Asia Kra-Dai/Hmong-Mien & Tibeto-Burman modern cohorts are not mis-tagged as Northern Sinitic (protects Hanoi & Northern Sinitic centroid)
    for (const id of [
      'xmod_bunu_youmai_yao',
      'xmod_bunu_baiku_yao',
      'xmod_bouyei_guizhou_anshun_guanling',
      'xmod_sui_guangxi_huanjiang',
      'xmod_mulao_guizhou_majiang',
    ]) {
      const m = modById.get(id);
      assert.equal(m?.subgroup, 'Kra-Dai & Hmong-Mien', `${id} must be Kra-Dai & Hmong-Mien`);
      assert.equal(m?.macroGroup, 'Mainland Southeast Asian', `${id} macroGroup must be Mainland Southeast Asian`);
      assert.equal(m?.worldScope, 'southeast_asia', `${id} worldScope must be southeast_asia`);
    }
    assert.equal(modById.get('xmod_gyalrong')?.subgroup, 'Tibetic & Qiangic');
    assert.equal(modById.get('xmod_gyalrong')?.worldScope, 'east_asia');
    assert.equal(modById.get('xmod_jingpo_yunnan')?.subgroup, 'Tibeto-Burman (Mainland SEA)');
    assert.equal(modById.get('xmod_jingpo_yunnan')?.worldScope, 'southeast_asia');
  });

  it('G3: enforces 188-checkpoint global historical-majority oracle with 0 P0 failures across People Groups & Hybrid Territories x parent/subgroup x includePeriphery false/true', () => {
    assert.equal(GLOBAL_CHECKPOINTS.length, 188);
    const cpIdSet = new Set(GLOBAL_CHECKPOINTS.map(c => c.id));
    for (const id of CHECKED_CP_IDS) {
      assert.ok(cpIdSet.has(id), `Hardcoded checkpoint ID ${id} missing from GLOBAL_CHECKPOINTS`);
    }
    const byRegion = new Map();
    for (const cp of GLOBAL_CHECKPOINTS) {
      if (!byRegion.has(cp.macroRegion)) byRegion.set(cp.macroRegion, []);
      byRegion.get(cp.macroRegion).push(cp);
    }

    const failures = [];
    for (const scope of SCOPES) {
      const cps = byRegion.get(scope) ?? [];
      for (const periph of [false, true]) {
        const sh = bundleFor(scope, periph);
        for (const epoch of ['copper_bronze', 'iron_age', 'migration', 'medieval', 'modern']) {
          for (const gran of ['parent', 'subgroup']) {
            const pg = getPG(epoch, gran, scope, scope, periph);
            for (const cp of cps) {
              const cell = sampleCell(pg, cp.lon, cp.lat, false);
              if (!cell) continue;
              const err = checkCheckpointP0(cp, cell.primary, epoch, epoch);
              if (err) failures.push(`PG|${scope}|${epoch}|${gran}|p=${periph}|${cp.id}:${err}`);
            }
          }
        }
        const hybPairs =
          scope === 'europe'
            ? [
                ['iron_age', 'iron_age'],
                ['migration', 'modern'],
                ['medieval', 'modern'],
                ['modern', 'iron_age'],
                ['modern', 'migration'],
                ['modern', 'modern'],
              ]
            : scope === 'east_asia'
              ? [
                  ['migration', 'iron_age'],
                  ['medieval', 'iron_age'],
                  ['modern', 'modern'],
                ]
              : [
                  ['medieval', 'medieval'],
                  ['migration', 'modern'],
                  ['modern', 'modern'],
                ];
        for (const [ep, basis] of hybPairs) {
          for (const gran of ['parent', 'subgroup']) {
            const hyb = getHYB(ep, basis, scope, gran, scope, periph);
            for (const cp of cps) {
              const cell = sampleCell(hyb, cp.lon, cp.lat, true);
              if (!cell) continue;
              const err = checkCheckpointP0(cp, cell.primary, ep, basis);
              if (err) failures.push(`HYB|${scope}|${ep}x${basis}|${gran}|p=${periph}|${cp.id}:${err}`);
            }
          }
        }
      }
    }

    // World sweep across all 188 checkpoints
    for (const [ep, basis] of [
      ['copper_bronze', 'copper_bronze'],
      ['iron_age', 'iron_age'],
      ['medieval', 'medieval'],
      ['modern', 'modern'],
    ]) {
      for (const gran of ['parent', 'subgroup']) {
        const pg = getPG(ep, gran, 'world', 'global', false);
        const hyb = getHYB(ep, basis, 'world', gran, 'global', false);
        for (const cp of GLOBAL_CHECKPOINTS) {
          const cPg = sampleCell(pg, cp.lon, cp.lat, false);
          if (cPg) {
            const err = checkCheckpointP0(cp, cPg.primary, ep, ep);
            if (err) failures.push(`PG|world|${ep}|${gran}|${cp.id}:${err}`);
          }
          const cHyb = sampleCell(hyb, cp.lon, cp.lat, true);
          if (cHyb) {
            const err = checkCheckpointP0(cp, cHyb.primary, ep, basis);
            if (err) failures.push(`HYB|world|${ep}x${basis}|${gran}|${cp.id}:${err}`);
          }
        }
      }
    }

    assert.deepEqual(failures, []);

    // Serbia proper (>= 75% Early Slavic) on Modern x Migration (pin=true, adc=0.25) across both periphery states
    for (const periph of [false, true]) {
      const hyb = getHYB('modern', 'migration', 'europe', 'subgroup', 'europe', periph);
      let total = 0;
      let slavic = 0;
      for (let r = 0; r < hyb.rows; r++) {
        const lat = hyb.bounds.maxLat - (r / (hyb.rows - 1)) * (hyb.bounds.maxLat - hyb.bounds.minLat);
        if (lat < 43.0 || lat > 45.8) continue;
        for (let c = 0; c < hyb.cols; c++) {
          const lon = hyb.bounds.minLon + (c / (hyb.cols - 1)) * (hyb.bounds.maxLon - hyb.bounds.minLon);
          if (lon < 19.3 || lon > 22.0 || (lon > 21.2 && lat > 44.8)) continue;
          const idx = r * hyb.cols + c;
          if (!hyb.landMask[idx] || hyb.primaryIdx[idx] < 0) continue;
          total++;
          if (/Early Slavic/i.test(hyb.groupKeys[hyb.primaryIdx[idx]])) slavic++;
        }
      }
      assert.ok(total >= 20, `Expected >= 20 Serbia land cells, got ${total}`);
      assert.ok(
        slavic / total >= 0.75,
        `Serbia proper modern x migration Early Slavic share ${((slavic * 100) / total).toFixed(1)}% < 75% (periph=${periph})`,
      );
    }
  });

  it('G4: enforces Dot-to-Surface Consistency Invariant (>= 94%) plus Flanders and W/SW England regressions on both periphery states', () => {
    for (const periph of [false, true]) {
      const hybIa = getHYB('modern', 'iron_age', 'europe', 'subgroup', 'europe', periph);
      const wf = sampleCell(hybIa, 3.1, 51.05, true);
      assert.ok(wf && wf.primary !== 'Gaulish (La Tene)', `West Flanders shaded Gaulish (periph=${periph}): ${JSON.stringify(wf)}`);
      assert.match(wf.primary, /Germanic/i);

      const devon = sampleCell(hybIa, -3.53, 50.72, true);
      const devonDot = hybIa.points.find(p => p.id === 'mod_en_sw');
      assert.ok(devon && devonDot, `Missing Devon cell or mod_en_sw dot (periph=${periph})`);
      const devonDotLead = devonDot.slices[0]?.key;
      assert.match(devonDotLead ?? '', /Brythonic|Germanic/i, `mod_en_sw dot lead must be Brythonic or Germanic, got ${devonDotLead}`);
      assert.ok(
        devon.primary === devonDotLead || (devon.isHybrid && devon.secondary === devonDotLead),
        `SW England surface disagrees with mod_en_sw dot lead ${devonDotLead} (periph=${periph}): ${JSON.stringify(devon)}`,
      );
      const midlands = sampleCell(hybIa, -1.5, 52.4, true);
      const midDot = hybIa.points.find(p => p.id === 'mod_english');
      assert.ok(midlands && midDot, `Missing Midlands cell or mod_english dot (periph=${periph})`);
      const midDotLead = midDot.slices[0]?.key;
      assert.match(midDotLead ?? '', /Brythonic|Germanic/i, `mod_english dot lead must be Brythonic or Germanic, got ${midDotLead}`);
      assert.ok(
        midlands.primary === midDotLead || (midlands.isHybrid && midlands.secondary === midDotLead),
        `English Midlands surface disagrees with mod_english dot lead ${midDotLead} (periph=${periph}): ${JSON.stringify(midlands)}`,
      );

      for (const basis of ['iron_age', 'migration', 'modern']) {
        const hyb = getHYB('modern', basis, 'europe', 'subgroup', 'europe', periph);
        let checked = 0;
        let matched = 0;
        for (const pt of hyb.points) {
          if ((pt.n ?? 0) < 5 || pt.slices.length === 0 || pt.slices[0].share < 0.4) continue;
          const cell = sampleCell(hyb, pt.lon, pt.lat, true);
          if (!cell) continue;
          checked++;
          const lead = pt.slices[0].key;
          if (cell.primary === lead || (cell.isHybrid && cell.secondary === lead)) matched++;
        }
        assert.ok(checked >= 100, `Expected >= 100 multi-sample dots on europe modern x ${basis}, got ${checked}`);
        assert.ok(
          matched / checked >= 0.94,
          `Dot-to-surface consistency on europe modern x ${basis} (periph=${periph}): ${((matched * 100) / checked).toFixed(1)}% < 94%`,
        );
      }
    }
  });

  it('G5: enforces Halo Label Coordinate Bounds across regional and global Hybrid maps', () => {
    const violations = [];
    for (const periph of [false, true]) {
      for (const [ep, basis] of [
        ['migration', 'modern'],
        ['medieval', 'modern'],
        ['modern', 'modern'],
        ['modern', 'medieval'],
        ['medieval', 'medieval'],
      ]) {
        const hyb = getHYB(ep, basis, 'europe', 'subgroup', 'europe', periph);
        for (const lbl of hyb.labels) {
          if (lbl.cellCount <= 0) continue;
          if (DIASPORA_RE.test(lbl.label)) violations.push(`DIASPORA_LBL:${ep}x${basis}/p=${periph}:${lbl.label}`);
          if (/Medieval Balkan Romance & Albanian/.test(lbl.label)) {
            violations.push(`LEGACY_ALBANIAN_LBL:${ep}x${basis}/p=${periph}:${lbl.label}`);
          }
          if (/\bAlbanian\b/.test(lbl.label) && lbl.lat > 42.9) {
            violations.push(`ALBANIAN_NORTH:${ep}x${basis}/p=${periph}:${lbl.label}@(${lbl.lon.toFixed(1)},${lbl.lat.toFixed(1)})`);
          }
          if (/Medieval Low Countries/.test(lbl.label) && (lbl.lon > 10.5 || lbl.lat < 48.0)) {
            violations.push(`LOW_COUNTRIES_OOB:${ep}x${basis}/p=${periph}:${lbl.label}@(${lbl.lon.toFixed(1)},${lbl.lat.toFixed(1)})`);
          }
          if (ep !== 'medieval' && /Anatolian Turkish/.test(lbl.label) && lbl.lat > 43.0 && lbl.lon > 40.0) {
            violations.push(`ANATOLIAN_CAUCASUS:${ep}x${basis}/p=${periph}:${lbl.label}@(${lbl.lon.toFixed(1)},${lbl.lat.toFixed(1)})`);
          }
        }
      }
    }
    assert.deepEqual(violations, []);
  });

  it('G6: enforces Iron Age & Cross-Epoch Far-Corner-Grab Guard (Poland Thracian/Hellenic <= 5% at ADC = 0.25 + global guard)', () => {
    const eu = bundleFor('europe', false);
    for (const [gran, badRe] of [
      ['subgroup', /^Thracian$/i],
      ['parent', /^Hellenic$/i],
    ]) {
      const pies = g25.computeMapAncestryPies('modern', 'iron_age', 'europe', {
        granularity: gran,
        worldScope: 'europe',
        includePeriphery: false,
        adcPenalty: 0.25,
        knownGroupPinning: true,
        ...eu,
      });
      const slavPies = pies.filter(
        p =>
          !/hungarian|tatar|jew|roma|vlach|german|chernivtsi|zakarpattia|ivano_frankivsk|moldova|ternopil/i.test(
            `${p.id} ${p.display}`,
          ) && /polish|sorb|kashub|slovincian|belarus|ukrain|czech|slovak/i.test(`${p.id} ${p.display}`),
      );
      assert.ok(slavPies.length >= 20, `Expected >= 20 West/East Slavic modern pops, got ${slavPies.length}`);
      for (const p of slavPies) {
        const hit = p.slices.find(s => badRe.test(s.key));
        const share = hit ? hit.share : 0;
        assert.ok(share <= 0.05, `${p.id} grabbed ${(share * 100).toFixed(1)}% spurious ${hit?.key} (${gran})`);
      }
    }

    // Global far-corner guard across all 7 regional scopes on modern x iron_age
    for (const scope of SCOPES) {
      const sh = bundleFor(scope, false);
      const centroids = g25.buildGroupCentroids('iron_age', 'subgroup', { worldScope: scope, ...sh });
      const centByKey = new Map(centroids.map(c => [c.group, c.coords]));
      const pies = g25.computeMapAncestryPies('modern', 'iron_age', scope, {
        granularity: 'subgroup',
        worldScope: scope,
        includePeriphery: false,
        adcPenalty: 0.25,
        knownGroupPinning: true,
        ...sh,
      });
      for (const p of pies) {
        if (/^m(?:1900|2026)_/.test(p.id)) continue;
        let minD = Infinity;
        let localCount = 0;
        for (const c of centroids) {
          const d = g25.euclideanDistance(p.coords, c.coords);
          if (d < minD) minD = d;
          if (d <= 0.095) localCount++;
        }
        if (minD > 0.045 || localCount < 4) continue;
        const cut = Math.max(0.145, minD * 4.5);
        for (const s of p.slices) {
          const cVec = centByKey.get(s.key);
          if (!cVec) continue;
          const d = g25.euclideanDistance(p.coords, cVec);
          if (d >= cut && s.share >= 0.1) {
            const pins = g25.resolveKnownGroupPins(
              { id: p.id, display: p.display, country: p.country, targetEpoch: 'modern' },
              'iron_age',
              'subgroup',
              centroids.map(c => c.group),
            );
            if (!pins.lowerBounds[s.key]) {
              const prepFull = g25.prepareCentroidSimplex(centroids);
              const prepWithout = g25.prepareCentroidSimplex(centroids.filter(c => c.group !== s.key));
              const solFull = g25.solveCentroidSimplex(prepFull, p.coords, 0.25, pins.lowerBounds);
              const solWithout = g25.solveCentroidSimplex(prepWithout, p.coords, 0.25, pins.lowerBounds);
              const regret = solWithout.distance - solFull.distance;
              if (regret <= 0.0045) {
                assert.fail(
                  `${scope}/${p.id} grabbed ${(s.share * 100).toFixed(1)}% of low-regret far-corner ${s.key} (d=${d.toFixed(4)}, regret=${regret.toFixed(5)})`,
                );
              }
            }
          }
        }
      }
    }
  });

  it('G7: verifies m68-1 Migration subgroups (3-way Early Slavic, 2-way Italic Roman, unified North Germanic), m68-3 4-way Iron Age Iberian fork, and CIEDE2000 >= 20 / WCAG AA palette', () => {
    // 1. m68-1 Migration Early Slavic 3-way split under preserved parent Slavic
    const migAll = ext.ALL_ANCIENT_COHORTS.filter(c => c.epoch === 'migration' && c.worldScope === 'europe');
    assert.equal(migAll.some(c => c.subgroup === 'Early Slavic'), false, 'Unsplit Migration Early Slavic must not remain');
    const slavSubMins = [
      ['Western Early Slavic (Venethi)', 9],
      // H8-B-01 excluded 7 embargoed 10.1038/s41586-026-10358-1 Volga/Dobruja rows; pure Gretzinger 2025 Grodek Antes remain active
      ['Eastern Early Slavic (Antes)', 2],
      ['Southern Early Slavic (Sclaveni)', 9],
    ];
    for (const [sg, minCount] of slavSubMins) {
      const list = migAll.filter(c => c.subgroup === sg && c.models.length > 0);
      assert.ok(list.length >= minCount, `Expected >= ${minCount} active cohorts in ${sg}, got ${list.length}`);
      assert.ok(list.every(c => c.parentGroup === 'Slavic'), `${sg} must keep parentGroup Slavic`);
    }
    assert.ok(
      typeof g25.EARLY_SLAVIC_SUBGROUP_METHODOLOGY_NOTE === 'string' &&
        g25.EARLY_SLAVIC_SUBGROUP_METHODOLOGY_NOTE.includes('Venethi') &&
        g25.EARLY_SLAVIC_SUBGROUP_METHODOLOGY_NOTE.includes('Antes') &&
        g25.EARLY_SLAVIC_SUBGROUP_METHODOLOGY_NOTE.includes('Sclaveni'),
    );

    // 2. North Germanic remains unified in Migration Period
    const ngMig = migAll.filter(c => c.subgroup === 'North Germanic' && c.models.length > 0);
    assert.ok(ngMig.length >= 10, 'Migration North Germanic must remain unified');

    // 3. m68-1 Migration Italic Roman split (d >= 0.025) under preserved parent Italic Roman (H5-A-04: 100% Italy-only Northern Italic)
    assert.equal(migAll.some(c => c.subgroup === 'Italic Roman'), false, 'Unsplit Migration Italic Roman subgroup must not remain');
    const northIt = migAll.filter(c => c.subgroup === 'Northern Italic (Cisalpine / Annonaria)' && c.models.length > 0);
    const southIt = migAll.filter(c => c.subgroup === 'Southern & Imperial Italic (Suburbicaria)' && c.models.length > 0);
    assert.ok(northIt.length >= 10 && southIt.length >= 20, `Expected >= 10 Northern Italic & >= 20 Southern Italic, got ${northIt.length}/${southIt.length}`);
    assert.ok(northIt.every(c => c.region === 'Italy'), 'Every Northern Italic (Cisalpine / Annonaria) cohort must sit in Italy (H5-A-04)');
    assert.ok(northIt.every(c => c.parentGroup === 'Italic Roman') && southIt.every(c => c.parentGroup === 'Italic Roman'));
    const dIt = g25.euclideanDistance(meanVector(northIt), meanVector(southIt));
    assert.ok(dIt >= 0.025, `Italic Roman North vs South G25 distance ${dIt.toFixed(4)} must be >= 0.025`);

    // 4. m68-3 Iron Age Iberian 4-subgroup fork
    const iaEu = ext.ALL_ANCIENT_COHORTS.filter(c => c.epoch === 'iron_age' && c.worldScope === 'europe');
    assert.equal(iaEu.some(c => c.subgroup === 'Iberian'), false, 'Unsplit Iron Age Iberian subgroup must not remain');
    const ibSubs = [
      ['Celtiberian', 'Continental Celtic'],
      ['Aquitanian (Vasconic)', 'Iberian'],
      ['Turdetani (Tartessian)', 'Iberian'],
      ['Mediterranean Iberian', 'Iberian'],
    ];
    const ibMeans = {};
    for (const [sg, expParent] of ibSubs) {
      const list = iaEu.filter(c => c.subgroup === sg && c.models.length > 0);
      assert.ok(list.length >= 4, `Expected >= 4 active Iron Age cohorts in ${sg}, got ${list.length}`);
      assert.ok(list.every(c => c.parentGroup === expParent), `${sg} parentGroup must be ${expParent}`);
      ibMeans[sg] = meanVector(list);
    }
    for (let i = 0; i < ibSubs.length; i++) {
      for (let j = i + 1; j < ibSubs.length; j++) {
        const d = g25.euclideanDistance(ibMeans[ibSubs[i][0]], ibMeans[ibSubs[j][0]]);
        assert.ok(d >= 0.015, `Expected distinct Iberian subgroup centroids ${ibSubs[i][0]} vs ${ibSubs[j][0]}, got d=${d.toFixed(4)}`);
      }
    }

    // 5. Distinct palette entries (WCAG AA >= 4.5:1 and CIEDE2000 >= 20 vs adjacent European subgroups)
    const sw = g25.CANONICAL_GROUP_SWATCHES;
    const newKeys = [
      'Western Early Slavic (Venethi)',
      'Eastern Early Slavic (Antes)',
      'Southern Early Slavic (Sclaveni)',
      'Northern Italic (Cisalpine / Annonaria)',
      'Southern & Imperial Italic (Suburbicaria)',
      'Celtiberian',
      'Aquitanian (Vasconic)',
      'Turdetani (Tartessian)',
      'Mediterranean Iberian',
      'Medieval Balkan Romance & Illyrian-Descended',
    ];
    for (const k of newKeys) {
      assert.ok(sw[k], `Missing CANONICAL_GROUP_SWATCHES entry for ${k}`);
      assert.ok(contrastRatio(sw[k].color, sw[k].ink) >= 4.5, `WCAG AA failed for ${k}`);
    }
    const adjacentPairs = [
      ['Western Early Slavic (Venethi)', 'Eastern Early Slavic (Antes)'],
      ['Western Early Slavic (Venethi)', 'Southern Early Slavic (Sclaveni)'],
      ['Eastern Early Slavic (Antes)', 'Southern Early Slavic (Sclaveni)'],
      ['Western Early Slavic (Venethi)', 'Baltic Iron Age'],
      ['Western Early Slavic (Venethi)', 'West Germanic (Elbe)'],
      ['Eastern Early Slavic (Antes)', 'Sarmatian & Alan (Iranic Steppe)'],
      ['Eastern Early Slavic (Antes)', 'Volga-Uralic & Proto-Ugric (Mazunino / Kushnarenkovo)'],
      ['Southern Early Slavic (Sclaveni)', 'Balkan Roman'],
      ['Southern Early Slavic (Sclaveni)', 'Northern Italic (Cisalpine / Annonaria)'],
      ['Southern Early Slavic (Sclaveni)', 'Avar Steppe'],
      ['Northern Italic (Cisalpine / Annonaria)', 'Southern & Imperial Italic (Suburbicaria)'],
      ['Northern Italic (Cisalpine / Annonaria)', 'Alpine Roman'],
      ['Northern Italic (Cisalpine / Annonaria)', 'East Germanic'],
      ['Southern & Imperial Italic (Suburbicaria)', 'Balkan Roman'],
      ['Southern & Imperial Italic (Suburbicaria)', 'Late Antique Greek'],
      ['Southern & Imperial Italic (Suburbicaria)', 'Byzantine Anatolia'],
      ['Celtiberian', 'Aquitanian (Vasconic)'],
      ['Celtiberian', 'Turdetani (Tartessian)'],
      ['Celtiberian', 'Mediterranean Iberian'],
      ['Aquitanian (Vasconic)', 'Mediterranean Iberian'],
      ['Aquitanian (Vasconic)', 'Gaulish (La Tene)'],
      ['Aquitanian (Vasconic)', 'Punic & Levantine'],
      ['Turdetani (Tartessian)', 'Mediterranean Iberian'],
    ];
    for (const [a, b] of adjacentPairs) {
      const de = deltaE2000(sw[a].color, sw[b].color);
      assert.ok(de >= 20, `CIEDE2000(${a}, ${b}) = ${de.toFixed(1)} < 20`);
    }

    // C-1: maxAnchors > 180 and < 180 are honored without silent 180 truncation
    const synth210 = Array.from({ length: 210 }, (_, i) => ({
      lon: -8 + (i % 21) * 1.4,
      lat: 38 + Math.floor(i / 21) * 1.8,
      values: [i % 2, 1 - (i % 2)],
      weight: 1,
    }));
    const k260 = g25.solveMultiChannelKrigingGrids(synth210, 2, 'europe', {
      gridSize: { cols: 24, rows: 16 },
      maxAnchors: 260,
      aggregation: 'mean',
    });
    assert.ok(k260.anchorCount > 180, `Expected maxAnchors: 260 to retain > 180 anchors, got ${k260.anchorCount}`);
    const k16 = g25.solveMultiChannelKrigingGrids(synth210.slice(0, 24), 2, 'europe', {
      gridSize: { cols: 24, rows: 16 },
      maxAnchors: 16,
      aggregation: 'mean',
    });
    assert.ok(k16.anchorCount <= 16, `Expected maxAnchors: 16 to cap <= 16 anchors, got ${k16.anchorCount}`);

    // C-2 & C-6: backward medieval/migration x modern pins preserve Italy/England/Benelux/North Germany accurately
    const medMod = getHYB('medieval', 'modern', 'europe', 'subgroup', 'europe', false);
    assert.notEqual(sampleCell(medMod, 16.87, 41.12, true)?.primary, 'Anatolian Turkish', 'Apulia medieval x modern must not be Anatolian Turkish');
    const migMod = getHYB('migration', 'modern', 'europe', 'subgroup', 'europe', false);
    assert.equal(sampleCell(migMod, 5.12, 52.09, true)?.primary, 'Northwest Germanic (North Sea)');
    assert.equal(sampleCell(migMod, 9.99, 53.55, true)?.primary, 'Northwest Germanic (North Sea)');

    // C-5: regret-gated far-corner guard does not distort genuine admixed Greek or Levantine targets
    const euPiesIa = g25.computeMapAncestryPies('modern', 'iron_age', 'europe', {
      granularity: 'subgroup',
      worldScope: 'europe',
      includePeriphery: false,
      adcPenalty: 0.25,
      knownGroupPinning: true,
      ...bundleFor('europe', false),
    });
    const grAtt = euPiesIa.find(p => p.id === 'mod_gr_att');
    assert.ok(grAtt && grAtt.distance < 0.01, `mod_gr_att iron_age fit must stay tight (< 0.01), got ${grAtt?.distance}`);
    const menaPiesMig = g25.computeMapAncestryPies('modern', 'migration', 'mena', {
      granularity: 'subgroup',
      worldScope: 'mena',
      includePeriphery: false,
      adcPenalty: 0.25,
      knownGroupPinning: true,
      ...bundleFor('mena', false),
    });
    const syr = menaPiesMig.find(p => p.id === 'mod_syrian');
    assert.ok(syr && syr.distance < 0.01, `mod_syrian migration fit must stay tight (< 0.01), got ${syr?.distance}`);

    // C-9: Albanian Balkan & Daco-Roman descriptor resolves Albanian on modern subgroup
    const albPin = g25.resolveKnownGroupPins(
      { id: 'test_alb_mig', display: 'Albania Late Antiquity', country: 'Albania', parentGroup: 'Balkan & Daco-Roman', targetEpoch: 'migration' },
      'modern',
      'subgroup',
      ['Albanian', 'Eastern Romance (Romanian & Moldovan)', 'Hellenic (Greek & Aegean)'],
    );
    assert.ok((albPin.lowerBounds.Albanian ?? 0) >= 0.5);

    // R2-C4, R3-C2, R4-C1, R5-C1, R6-C1/C4: canonical deduplicated rendered-border adjacency + co-stripe CIEDE2000 >= 20 scan for ALL 13 added/modified swatches across all 9 surfaces (europe F/T, mena F/T, mediterranean europe F/T & mena F/T, world) x both pinning states x all 5 target epochs
    const newKeySet = new Set([
      ...newKeys,
      'Punic & Levantine',
      'Punic & Amazigh North Africa IA',
      'Byzantine Levant',
    ]);
    for (const k of newKeySet) {
      assert.ok(sw[k], `Missing CANONICAL_GROUP_SWATCHES entry for ${k}`);
      assert.ok(contrastRatio(sw[k].color, sw[k].ink) >= 4.5, `WCAG AA failed for ${k}`);
    }
    const borderViolations = [];
    const seenBorder = new Set();
    const fastGrid = { cols: 72, rows: 44 };
    for (const [reg, sc, periph] of [
      ['europe', 'europe', false],
      ['europe', 'europe', true],
      ['mena', 'mena', false],
      ['mena', 'mena', true],
      ['mediterranean', 'europe', false],
      ['mediterranean', 'europe', true],
      ['mediterranean', 'mena', false],
      ['mediterranean', 'mena', true],
      ['world', 'global', false],
    ]) {
      const shBundle = bundleFor(sc, periph);
      for (const ep of ['iron_age', 'migration', 'medieval']) {
        const pgKey = `${ep}|subgroup|${reg}|${sc}|${periph ? 1 : 0}`;
        const pg =
          pgMemo.get(pgKey) ??
          g25.computePeopleGroupTerritories(ep, 'subgroup', reg, {
            worldScope: sc,
            includePeriphery: periph,
            gridSize: fastGrid,
            ...shBundle,
          });
        const pgCol = new Map(pg.groups.map(g => [g.key, g.color]));
        const checkEdge = (a, b, colorMap, tag) => {
          if (!a || !b || a === b || (!newKeySet.has(a) && !newKeySet.has(b))) return;
          const ca = colorMap.get(a);
          const cb = colorMap.get(b);
          if (!ca || !cb) return;
          const pk = a < b ? `${ep}|${a}|${b}|${ca}|${cb}` : `${ep}|${b}|${a}|${cb}|${ca}`;
          if (seenBorder.has(pk)) return;
          seenBorder.add(pk);
          const de = deltaE2000(ca, cb);
          if (de < 20) borderViolations.push(`${tag}:${reg}(${sc},p=${periph}):${ep}:${a}(${ca}) vs ${b}(${cb})=${de.toFixed(1)}`);
        };
        for (let r = 0; r < pg.rows; r++) {
          for (let c = 0; c < pg.cols; c++) {
            const i = r * pg.cols + c;
            const g = pg.groupIndexGrid[i];
            if (g < 0) continue;
            const k = pg.groups[g].key;
            if (c + 1 < pg.cols && pg.groupIndexGrid[i + 1] >= 0) checkEdge(k, pg.groups[pg.groupIndexGrid[i + 1]].key, pgCol, 'PG');
            if (r + 1 < pg.rows && pg.groupIndexGrid[i + pg.cols] >= 0) checkEdge(k, pg.groups[pg.groupIndexGrid[i + pg.cols]].key, pgCol, 'PG');
          }
        }
        for (const pin of [true, false]) {
          const targetEpochs =
            pin && reg !== 'mediterranean'
              ? ['copper_bronze', 'iron_age', 'migration', 'medieval', 'modern']
              : [ep, 'modern'];
          for (const targetEp of targetEpochs) {
            const hybKey = `${targetEp}|${ep}|${reg}|subgroup|${sc}|${periph ? 1 : 0}`;
            const hyb =
              (pin ? hybMemo.get(hybKey) : undefined) ??
              g25.computeHybridTerritoryMap(targetEp, ep, reg, {
                granularity: 'subgroup',
                worldScope: sc,
                includePeriphery: periph,
                adcPenalty: 0.25,
                knownGroupPinning: pin,
                gridSize: fastGrid,
                ...shBundle,
              });
            const hybCol = new Map(hyb.groups.map(g => [g.key, g.color]));
            for (let r = 0; r < hyb.rows; r++) {
              for (let c = 0; c < hyb.cols; c++) {
                const i = r * hyb.cols + c;
                const p = hyb.primaryIdx[i];
                if (p < 0) continue;
                const kp = hyb.groupKeys[p];
                if (hyb.isHybridGrid[i] && hyb.secondaryIdx[i] >= 0) checkEdge(kp, hyb.groupKeys[hyb.secondaryIdx[i]], hybCol, `HYB-stripe(${targetEp},pin=${pin})`);
                if (c + 1 < hyb.cols && hyb.primaryIdx[i + 1] >= 0) checkEdge(kp, hyb.groupKeys[hyb.primaryIdx[i + 1]], hybCol, `HYB(${targetEp},pin=${pin})`);
                if (r + 1 < hyb.rows && hyb.primaryIdx[i + hyb.cols] >= 0) checkEdge(kp, hyb.groupKeys[hyb.primaryIdx[i + hyb.cols]], hybCol, `HYB(${targetEp},pin=${pin})`);
              }
            }
          }
        }
      }
    }
    assert.ok(seenBorder.size >= 180, `Expected >= 180 unique rendered border color-pairs audited, got ${seenBorder.size}`);
    assert.deepEqual(borderViolations, []);

    // R6-C2: symmetric migration -> iron_age self-subgroup preservation for West/East Germanic & Gaelic/Pictish
    for (const [parentGroup, subgroup] of [
      ['Germanic', 'West Germanic (Weser-Rhine)'],
      ['Germanic', 'West Germanic (Elbe)'],
      ['Germanic', 'West Germanic (North Sea)'],
      ['Germanic', 'East Germanic'],
      ['Insular Celtic', 'Gaelic & Pictish (Scotland & Ireland)'],
    ]) {
      const res = g25.resolveKnownGroupPins(
        { id: `test_mig_ia_${subgroup}`, display: subgroup, country: 'Germany', parentGroup, subgroup, targetEpoch: 'migration' },
        'iron_age',
        'subgroup',
        [subgroup, 'North Germanic', 'Brythonic (Britain & Wales)'],
      );
      assert.ok((res.lowerBounds[subgroup] ?? 0) >= 0.5, `Expected ${subgroup} self-pin on migration -> iron_age`);
    }
    const migIaSub = getHYB('migration', 'iron_age', 'europe', 'subgroup', 'europe', false);
    assert.match(sampleCell(migIaSub, 6.96, 50.94, true)?.primary ?? '', /^West Germanic/);
    assert.match(sampleCell(migIaSub, 5.12, 52.09, true)?.primary ?? '', /^West Germanic/);

    // R4-C2 & R5-C2: Medieval Albanian and Italian cohorts resolve regionally on modern, iron_age, and copper_bronze (zero Iberian mispinning)
    const medAlbDesc = {
      id: 'med_blk_al_medieval',
      display: 'Albania Medieval',
      country: 'Albania',
      parentGroup: 'Medieval Iberian & Med',
      subgroup: 'Medieval Balkan Romance & Illyrian-Descended',
      targetEpoch: 'medieval',
    };
    const medItDesc = {
      id: 'med_it_lombardy',
      display: 'Italy Lombardy High Medieval Milan',
      country: 'Italy',
      parentGroup: 'Medieval Iberian & Med',
      subgroup: 'Medieval Italian & Sicilian',
      targetEpoch: 'medieval',
    };
    const medAlbParent = g25.resolveKnownGroupPins(medAlbDesc, 'modern', 'parent', ['Hellenic & Paleo-Balkan', 'Romance', 'Slavic']);
    assert.ok((medAlbParent.lowerBounds['Hellenic & Paleo-Balkan'] ?? 0) >= 0.5);
    assert.equal(medAlbParent.lowerBounds.Romance ?? 0, 0);
    const medAlbSub = g25.resolveKnownGroupPins(medAlbDesc, 'modern', 'subgroup', ['Albanian', 'Italo-Romance & Sardinian', 'South Slavic']);
    assert.ok((medAlbSub.lowerBounds.Albanian ?? 0) >= 0.5);

    const medAlbIaP = g25.resolveKnownGroupPins(medAlbDesc, 'iron_age', 'parent', ['Paleo-Balkan', 'Iberian', 'Italic']);
    assert.ok((medAlbIaP.lowerBounds['Paleo-Balkan'] ?? 0) >= 0.35);
    assert.equal(medAlbIaP.lowerBounds.Iberian ?? 0, 0);
    const medAlbIaS = g25.resolveKnownGroupPins(medAlbDesc, 'iron_age', 'subgroup', ['Illyrian', 'Mediterranean Iberian', 'Latin & Italic']);
    assert.ok((medAlbIaS.lowerBounds.Illyrian ?? 0) >= 0.35);
    assert.equal(medAlbIaS.lowerBounds['Mediterranean Iberian'] ?? 0, 0);
    const medItIaS = g25.resolveKnownGroupPins(medItDesc, 'iron_age', 'subgroup', ['Latin & Italic', 'Mediterranean Iberian', 'Illyrian']);
    assert.ok((medItIaS.lowerBounds['Latin & Italic'] ?? 0) >= 0.35);
    assert.equal(medItIaS.lowerBounds['Mediterranean Iberian'] ?? 0, 0);

    const medAlbCbS = g25.resolveKnownGroupPins(medAlbDesc, 'copper_bronze', 'subgroup', ['Carpathian-Balkan BA', 'Iberian Argaric BA', 'Italic & Nuragic BA']);
    assert.ok((medAlbCbS.lowerBounds['Carpathian-Balkan BA'] ?? 0) >= 0.35);
    assert.equal(medAlbCbS.lowerBounds['Iberian Argaric BA'] ?? 0, 0);
    const medItCbS = g25.resolveKnownGroupPins(medItDesc, 'copper_bronze', 'subgroup', ['Italic & Nuragic BA', 'Iberian Argaric BA', 'Carpathian-Balkan BA']);
    assert.ok((medItCbS.lowerBounds['Italic & Nuragic BA'] ?? 0) >= 0.35);
    assert.equal(medItCbS.lowerBounds['Iberian Argaric BA'] ?? 0, 0);

    // R2-C3: subgroup-coherent ancient cross-epoch pins (no Western Venethi/North Germanic/Med Iberian/Hungarian mispinning)
    const medMig = getHYB('medieval', 'migration', 'europe', 'subgroup', 'europe', false);
    assert.equal(sampleCell(medMig, 30.52, 50.45, true)?.primary, 'Eastern Early Slavic (Antes)');
    assert.equal(sampleCell(medMig, 23.32, 42.7, true)?.primary, 'Southern Early Slavic (Sclaveni)');
    assert.equal(sampleCell(medMig, 10.5, 45.0, true)?.primary, 'Northern Italic (Cisalpine / Annonaria)');
    assert.equal(sampleCell(medMig, 12.5, 41.9, true)?.primary, 'Southern & Imperial Italic (Suburbicaria)');
    const iaMig = getHYB('iron_age', 'migration', 'europe', 'subgroup', 'europe', false);
    assert.equal(sampleCell(iaMig, 6.96, 50.94, true)?.primary, 'West Germanic (Weser-Rhine)');
    assert.ok(
      ['West Germanic (North Sea)', 'West Germanic (Weser-Rhine)'].includes(sampleCell(iaMig, 5.12, 52.09, true)?.primary),
      `Utrecht iron_age->migration must be West Germanic (North Sea or Weser-Rhine), got ${sampleCell(iaMig, 5.12, 52.09, true)?.primary}`,
    );
    const migIa = getHYB('migration', 'iron_age', 'europe', 'subgroup', 'europe', false);
    assert.equal(sampleCell(migIa, -2.67, 42.85, true)?.primary, 'Aquitanian (Vasconic)');
    assert.equal(sampleCell(migIa, -5.5, 37.4, true)?.primary, 'Turdetani (Tartessian)');
    assert.equal(sampleCell(medMod, 16.37, 48.21, true)?.primary, 'Continental West Germanic (Central & Alpine)');
    assert.equal(sampleCell(medMod, 14.44, 50.08, true)?.primary, 'West Slavic');

    // R2-C5: hybridZones lead/follow ordering matches majority primaryIdx vote across cells
    for (const periph of [false, true]) {
      const hyb = getHYB('modern', 'iron_age', 'europe', 'subgroup', 'europe', periph);
      for (const z of hyb.hybridZones) {
        const pi = hyb.groupKeys.indexOf(z.primaryKey);
        const si = hyb.groupKeys.indexOf(z.secondaryKey);
        let cP = 0;
        let cS = 0;
        for (let i = 0; i < hyb.primaryIdx.length; i++) {
          if (!hyb.isHybridGrid[i]) continue;
          if (hyb.primaryIdx[i] === pi && hyb.secondaryIdx[i] === si) cP += 1;
          else if (hyb.primaryIdx[i] === si && hyb.secondaryIdx[i] === pi) cS += 1;
        }
        assert.ok(cP >= cS, `Inverted hybridZone ${z.hybridLabel} (periph=${periph}): primaryLead=${cP} < secondaryLead=${cS}`);
      }
    }

    // R2-C2: prunedPanelCache isolation between dropAnatolia and normal targets with addedGroups (order-invariant)
    const grRef = g25.MODERN_POPULATIONS.find(m => m.id === 'mod_gr_att');
    assert.ok(grRef);
    const tKeep = { ...grRef, id: 'syn_keep', display: 'Syn Keep', country: 'Greece', lat: 38.0, lon: 23.7 };
    const tDrop = { ...grRef, id: 'syn_drop', display: 'Syn Drop', country: 'Georgia', lat: 43.0, lon: 42.0 };
    const pOpts = {
      granularity: 'subgroup',
      worldScope: 'europe',
      includePeriphery: false,
      adcPenalty: 0.25,
      knownGroupPinning: true,
      addedGroups: ['Maghrebi & Amazigh (Berber)', 'West African (Niger-Congo)'],
    };
    const rKD = g25.computeMapAncestryPies('modern', 'modern', 'europe', { ...pOpts, extraModern: [tKeep, tDrop] }).find(p => p.id === 'syn_keep');
    const rDK = g25.computeMapAncestryPies('modern', 'modern', 'europe', { ...pOpts, extraModern: [tDrop, tKeep] }).find(p => p.id === 'syn_keep');
    assert.ok(rKD && rDK);
    assert.deepEqual(rKD.slices, rDK.slices, 'prunedPanelCache must be order-invariant across dropAnatolia targets');

    // R2-C6: symmetric modern diaspora quarantine on ancient-over-modern parent maps (mena medieval x modern)
    const menaBase = bundleFor('mena', false);
    const synDiasp = {
      ...grRef,
      id: 'syn_mena_diasp_jew',
      display: 'Synthetic Bukharian Jewish Enclave',
      country: 'Uzbekistan',
      macroGroup: 'Levantine & Mesopotamian',
      subgroup: 'Jewish Diaspora',
      worldScope: 'mena',
      lat: 39.8,
      lon: 64.4,
      n: 500,
      coords: grRef.coords.map(v => v * -0.5),
    };
    const mmClean = g25.computeHybridTerritoryMap('medieval', 'modern', 'mena', {
      granularity: 'parent',
      worldScope: 'mena',
      includePeriphery: false,
      adcPenalty: 0.25,
      knownGroupPinning: true,
      ...menaBase,
    });
    const mmWithDiasp = g25.computeHybridTerritoryMap('medieval', 'modern', 'mena', {
      granularity: 'parent',
      worldScope: 'mena',
      includePeriphery: false,
      adcPenalty: 0.25,
      knownGroupPinning: true,
      extraAncient: menaBase.extraAncient,
      extraModern: [...menaBase.extraModern, synDiasp],
    });
    assert.deepEqual(Array.from(mmWithDiasp.primaryIdx), Array.from(mmClean.primaryIdx), 'Injected modern diaspora enclave must not perturb medieval x modern parent surface');
  });

  it('G8: enforces regional Hybrid latency ceilings (cold Europe shard < 1500 ms; cold 4-region periphery < 2500 ms coverage / < 650 ms uninstrumented) and fast total oracle runtime', () => {
    const isCov = process.execArgv.some(a => a.includes('coverage'));
    const euCore = bundleFor('europe', false);
    g25.clearKrigingCache();
    g25.clearMapPiesCache();
    const t0 = performance.now();
    const hybCore = g25.computeHybridTerritoryMap('modern', 'iron_age', 'europe', {
      granularity: 'subgroup',
      worldScope: 'europe',
      includePeriphery: false,
      adcPenalty: 0.25,
      knownGroupPinning: true,
      ...euCore,
    });
    const coreMs = performance.now() - t0;
    assert.ok(hybCore.points.length >= 300);
    assert.ok(coreMs < 1500, `Cold Europe shard modern x iron_age (periph=false, 240 anchors) took ${coreMs.toFixed(1)} ms >= 1500 ms`);

    const euPeriph = bundleFor('europe', true);
    g25.clearKrigingCache();
    g25.clearMapPiesCache();
    const t1 = performance.now();
    const hybPeriph = g25.computeHybridTerritoryMap('modern', 'iron_age', 'europe', {
      granularity: 'subgroup',
      worldScope: 'europe',
      includePeriphery: true,
      adcPenalty: 0.25,
      knownGroupPinning: true,
      ...euPeriph,
    });
    const periphMs = performance.now() - t1;
    const periphMaxMs = isCov ? 2500 : 650;
    assert.ok(hybPeriph.points.length >= 500);
    assert.ok(periphMs < periphMaxMs, `Cold 4-region Europe periphery modern x iron_age (periph=true, 240 anchors) took ${periphMs.toFixed(1)} ms >= ${periphMaxMs} ms`);

    const totalSuiteMs = performance.now() - suiteStart;
    const maxSuiteMs = isCov ? 300_000 : 90_000;
    assert.ok(totalSuiteMs < maxSuiteMs, `Oracle suite elapsed ${totalSuiteMs.toFixed(0)} ms exceeded ${maxSuiteMs} ms ceiling`);
  });

  it('G9: v2.3.2 Cycle 5 Probe Alpha permanent fail-closed regressions (H5-A-01 through H5-A-12)', () => {
    const isCov = process.execArgv.some(a => a.includes('coverage'));
    const euCore = bundleFor('europe', false);
    const euPeriph = bundleFor('europe', true);
    const menaPeriph = bundleFor('mena', true);
    const amCore = bundleFor('americas', false);
    const globB = bundleFor('global', false);

    // H5-A-01: Co-located Rome preserves 51:9 Italo-Romance weight (never Hellenic) + 10:1 weighted Kriging + symmetric far-field IDW
    const medMigMod = getHYB('migration', 'modern', 'mediterranean', 'subgroup', 'europe', false);
    const rome = sampleCell(medMigMod, 12.5, 41.9, true);
    assert.equal(rome?.primary, 'Italo-Romance & Sardinian', `Rome migration x modern flipped to ${rome?.primary}`);
    const rC = Math.round(((12.5 - medMigMod.bounds.minLon) / (medMigMod.bounds.maxLon - medMigMod.bounds.minLon)) * (medMigMod.cols - 1));
    const rR = Math.round(((medMigMod.bounds.maxLat - 41.9) / (medMigMod.bounds.maxLat - medMigMod.bounds.minLat)) * (medMigMod.rows - 1));
    const romeShare = medMigMod.primaryShare[rR * medMigMod.cols + rC];
    assert.ok(romeShare >= 0.5, `Rome Italo-Romance share too low: ${romeShare}`);

    const weighted10to1 = [
      ...Array.from({ length: 10 }, () => ({ lon: 10, lat: 48, values: [1, 0], weight: 1 })),
      { lon: 10, lat: 48, values: [0, 1], weight: 1 },
    ];
    const k10 = g25.solveMultiChannelKrigingGrids(weighted10to1, 2, 'europe', { gridSize: { cols: 24, rows: 16 } });
    const k10C = Math.round(((10 - k10.bounds.minLon) / (k10.bounds.maxLon - k10.bounds.minLon)) * (k10.cols - 1));
    const k10R = Math.round(((k10.bounds.maxLat - 48) / (k10.bounds.maxLat - k10.bounds.minLat)) * (k10.rows - 1));
    const k10Idx = k10R * k10.cols + k10C;
    assert.ok(k10.channelGrids[0][k10Idx] >= 0.85, `10:1 co-located Kriging collapsed to ${k10.channelGrids[0][k10Idx]}`);

    const symProbe = g25.solveMultiChannelKrigingGrids(
      [{ lon: 10, lat: 50, values: [1, 0], weight: 1 }],
      2,
      'europe',
      { gridSize: { cols: 25, rows: 17 } },
    );
    const midC = Math.round(((10 - symProbe.bounds.minLon) / (symProbe.bounds.maxLon - symProbe.bounds.minLon)) * (symProbe.cols - 1));
    const midR = Math.round(((symProbe.bounds.maxLat - 50) / (symProbe.bounds.maxLat - symProbe.bounds.minLat)) * (symProbe.rows - 1));
    const cellLon = symProbe.bounds.minLon + (midC / (symProbe.cols - 1)) * (symProbe.bounds.maxLon - symProbe.bounds.minLon);
    const cellLat = symProbe.bounds.maxLat - (midR / (symProbe.rows - 1)) * (symProbe.bounds.maxLat - symProbe.bounds.minLat);
    const kSym = g25.solveMultiChannelKrigingGrids(
      [
        { lon: cellLon - 5, lat: cellLat, values: [1, 0], weight: 1 },
        { lon: cellLon + 5, lat: cellLat, values: [0, 1], weight: 1 },
      ],
      2,
      'europe',
      { gridSize: { cols: 25, rows: 17 } },
    );
    const midI = midR * kSym.cols + midC;
    assert.ok(kSym.landMask[midI], 'Expected Central Europe midpoint to be on land');
    assert.ok(
      Math.abs(kSym.channelGrids[0][midI] - kSym.channelGrids[1][midI]) < 1e-6,
      `Symmetric 2-anchor Kriging asymmetry: ${kSym.channelGrids[0][midI]} vs ${kSym.channelGrids[1][midI]}`,
    );

    // H5-A-02: Athens keeps Late Antique Greek & primaryShare >= secondaryShare with 0 solid losing-subgroup inversions
    for (const periph of [false, true]) {
      const euModMig = getHYB('modern', 'migration', 'europe', 'subgroup', 'europe', periph);
      const athens = sampleCell(euModMig, 23.73, 37.98, true);
      assert.equal(athens?.primary, 'Late Antique Greek', `Athens (periph=${periph}) flipped to ${athens?.primary}`);
      for (const map of [euModMig, getHYB('modern', 'iron_age', 'europe', 'subgroup', 'europe', periph)]) {
        for (let i = 0; i < map.primaryIdx.length; i++) {
          if (map.primaryIdx[i] < 0) continue;
          if (map.secondaryIdx[i] >= 0) {
            assert.ok(
              map.primaryShare[i] + 1e-6 >= map.secondaryShare[i],
              `Inverted primaryShare < secondaryShare at cell ${i}: ${map.primaryShare[i]} < ${map.secondaryShare[i]}`,
            );
          }
        }
      }
    }

    // H5-A-03 & H5-A-06: Two-sided pincer guard preserves real admixed, diaspora, and synthetic multi-continental ancestry while keeping fitAdmixture Poland/Ukraine clean
    const allPop = [...g25.MODERN_POPULATIONS, ...globB.extraModern];
    const findPop = id => allPop.find(p => p.id === id);
    const globMigC = g25.buildGroupCentroids('migration', 'subgroup', { worldScope: 'global', includePeriphery: false, ...globB });
    const globMigSrcs = globMigC.map(c => ({ id: c.group, group: c.group, coords: c.coords }));
    const afrikaner = findPop('xmod_afrikaner');
    assert.ok(afrikaner);
    const afOn = g25.fitAdmixture(globMigSrcs, afrikaner.coords, afrikaner.display, 0.25);
    const afOff = g25.fitAdmixture(globMigSrcs, afrikaner.coords, afrikaner.display, 0.25, undefined, { disablePincerGuard: true });
    assert.ok(Math.abs(afOn.distance - afOff.distance) < 1e-4, `Afrikaner distance distorted: ${afOn.distance} vs ${afOff.distance}`);
    assert.ok((afOn.shares.find(s => /hispano/i.test(s.group))?.share ?? 0) < 0.12);

    const euMigSrcs = g25
      .buildGroupCentroids('migration', 'subgroup', { worldScope: 'europe', includePeriphery: true, ...euPeriph })
      .map(c => ({ id: c.group, group: c.group, coords: c.coords }));
    for (const id of ['mod_ashkenazi_poland', 'mod_es_and']) {
      const pop = findPop(id);
      assert.ok(pop, `missing ${id}`);
      const rOn = g25.fitAdmixture(euMigSrcs, pop.coords, pop.display, 0.25);
      const rOff = g25.fitAdmixture(euMigSrcs, pop.coords, pop.display, 0.25, undefined, { disablePincerGuard: true });
      assert.ok(Math.abs(rOn.distance - rOff.distance) < 1e-4, `${id} fit distorted: ${rOn.distance} vs ${rOff.distance}`);
    }

    const euIaPies = g25.computeMapAncestryPies('modern', 'iron_age', 'europe', {
      granularity: 'subgroup',
      worldScope: 'europe',
      includePeriphery: false,
      adcPenalty: 0.25,
      knownGroupPinning: true,
      ...euCore,
    });
    const hung = euIaPies.find(p => p.id === 'mod_hungarian');
    assert.ok(hung);
    assert.ok((hung.slices.find(s => s.key === 'Thracian')?.share ?? 0) <= 0.05, 'mod_hungarian must not induce spurious Thracian');

    const globModSrcs = g25
      .buildGroupCentroids('modern', 'parent', { worldScope: 'global', includePeriphery: false, ...globB })
      .map(c => ({ id: c.group, group: c.group, coords: c.coords }));
    for (const [idA, idB, grpB] of [
      ['mod_polish', 'mod_yoruba', 'West African'],
      ['mod_polish', 'mod_han', 'Sinitic'],
      ['mod_irish', 'mod_japanese', 'Japonic & Koreanic'],
      ['mod_english', 'mod_quechua', 'Andean & South American'],
    ]) {
      const pA = findPop(idA);
      const pB = findPop(idB);
      const mix = pA.coords.map((v, i) => v * 0.85 + pB.coords[i] * 0.15);
      const rOn = g25.fitAdmixture(globModSrcs, mix, `Synthetic_${idA}_${idB}`, 0.25);
      const rOff = g25.fitAdmixture(globModSrcs, mix, `Synthetic_${idA}_${idB}`, 0.25, undefined, { disablePincerGuard: true });
      const shOn = rOn.shares.find(s => s.group === grpB)?.share ?? 0;
      const shOff = rOff.shares.find(s => s.group === grpB)?.share ?? 0;
      assert.ok(shOn >= 0.1 && Math.abs(shOn - shOff) < 0.01, `Synthetic 85/15 ${idA}+${idB} lost ${grpB}: ${shOn} vs ${shOff}`);
    }

    const euIaSubSrcs = g25
      .buildGroupCentroids('iron_age', 'subgroup', { worldScope: 'europe', includePeriphery: false, ...euCore })
      .map(c => ({ id: c.group, group: c.group, coords: c.coords }));
    for (const pid of ['mod_polish', 'm17_poland_eu_690', 'mod_ukrainian']) {
      const pop = findPop(pid);
      assert.ok(pop);
      const fit = g25.fitAdmixture(euIaSubSrcs, pop.coords, pop.display, 0.25);
      assert.ok((fit.shares.find(s => s.group === 'Thracian')?.share ?? 0) <= 0.05, `fitAdmixture ${pid} Thracian > 5%`);
    }

    // H5-A-04: Antes outlier removal + Northern Italic Milan purity
    const migEu = ext.ALL_ANCIENT_COHORTS.filter(c => c.epoch === 'migration' && c.worldScope === 'europe');
    const antes = migEu.filter(c => c.subgroup === 'Eastern Early Slavic (Antes)' && c.models.length > 0);
    const sclav = migEu.filter(c => c.subgroup === 'Southern Early Slavic (Sclaveni)' && c.models.length > 0);
    for (const badId of ['a17_mig_eu_872', 'a17_mig_eu_870', 'a17_mig_eu_864']) {
      assert.equal(antes.some(c => c.id === badId), false, `Outlier ${badId} must not remain in Antes`);
    }
    const modUa = findPop('mod_ukrainian');
    assert.ok(modUa);
    const dUaAntes = g25.euclideanDistance(meanVector(antes), modUa.coords);
    const dUaSclav = g25.euclideanDistance(meanVector(sclav), modUa.coords);
    assert.ok(dUaAntes <= 0.03 && dUaAntes < dUaSclav, `Antes (${dUaAntes.toFixed(4)}) must be <= 0.030 and closer to Ukrainians than Sclaveni (${dUaSclav.toFixed(4)})`);
    const migPg = getPG('migration', 'subgroup', 'europe', 'europe', false);
    const milanPg = sampleCell(migPg, 9.19, 45.46, false)?.primary;
    assert.equal(milanPg, 'Northern Italic (Cisalpine / Annonaria)', `Milan Migration PG flipped to ${milanPg}`);

    // H5-A-05: MENA periph=true Uzbekistan Central Asian bridge + Americas ancient x modern Panama guard
    const menaModPeriph = getHYB('modern', 'modern', 'mena', 'subgroup', 'mena', true);
    const bukhara = sampleCell(menaModPeriph, 64.4, 39.8, true);
    assert.equal(bukhara?.primary, 'Central Asian Turkic', `MENA periph=true Bukhara hijacked by ${bukhara?.primary}`);
    let uzTibeto = 0;
    for (let r = 0; r < menaModPeriph.rows; r++) {
      const lat = menaModPeriph.bounds.maxLat - (r / (menaModPeriph.rows - 1)) * (menaModPeriph.bounds.maxLat - menaModPeriph.bounds.minLat);
      for (let c = 0; c < menaModPeriph.cols; c++) {
        const lon = menaModPeriph.bounds.minLon + (c / (menaModPeriph.cols - 1)) * (menaModPeriph.bounds.maxLon - menaModPeriph.bounds.minLon);
        if (lon < 56 || lon > 73 || lat < 37 || lat > 45) continue;
        const p = menaModPeriph.primaryIdx[r * menaModPeriph.cols + c];
        if (p >= 0 && /Tibeto-Burman/i.test(menaModPeriph.groupKeys[p])) uzTibeto += 1;
      }
    }
    assert.equal(uzTibeto, 0, `MENA periph=true Uzbekistan had ${uzTibeto} Tibeto-Burman cells`);

    for (const ancEp of ['migration', 'iron_age']) {
      const amHyb = g25.computeHybridTerritoryMap(ancEp, 'modern', 'americas', {
        granularity: 'subgroup',
        worldScope: 'americas',
        includePeriphery: false,
        adcPenalty: 0.25,
        knownGroupPinning: true,
        ...amCore,
      });
      for (const [lon, lat, city] of [
        [-120.5, 36.7, 'California'],
        [-111.9, 40.7, 'Utah'],
        [-114.7, 44.1, 'Idaho'],
      ]) {
        const cell = sampleCell(amHyb, lon, lat, true);
        assert.notEqual(cell?.primary, 'Amazonian & Southern Cone', `Americas ${ancEp} x modern ${city} leaked Amazonian & Southern Cone`);
      }
    }

    // H5-A-07 & H5-A-12: Skopje South Slavic, mediterranean halo guards, mod_macedonian fit < 0.015, and n=0 Kriging NaN guard
    for (const periph of [false, true]) {
      const euModMod = getHYB('modern', 'modern', 'europe', 'subgroup', 'europe', periph);
      assert.equal(sampleCell(euModMod, 21.43, 42.0, true)?.primary, 'South Slavic', `Skopje (periph=${periph}) must be South Slavic`);
      assert.equal(sampleCell(euModMod, 19.82, 41.33, true)?.primary, 'Albanian', `Tirana (periph=${periph}) must stay Albanian`);
    }
    const medModEu = getHYB('modern', 'modern', 'mediterranean', 'subgroup', 'europe', true);
    assert.notEqual(sampleCell(medModEu, 26.5, 43.3, true)?.primary, 'Albanian', 'NE Bulgaria must not be Albanian on mediterranean');
    assert.notEqual(sampleCell(medModEu, 28.8, 47.0, true)?.primary, 'Albanian', 'Moldova must not be Albanian on mediterranean');
    const medModMena = getHYB('modern', 'modern', 'mediterranean', 'subgroup', 'mena', true);
    assert.ok(!/Tibeto-Burman/i.test(sampleCell(medModMena, 24.5, 46.5, true)?.primary ?? ''), 'Transylvania must not be Tibeto-Burman on mediterranean');

    const euMigPies = g25.computeMapAncestryPies('modern', 'migration', 'europe', {
      granularity: 'subgroup',
      worldScope: 'europe',
      includePeriphery: false,
      adcPenalty: 0.25,
      knownGroupPinning: true,
      ...euCore,
    });
    const mkPie = euMigPies.find(p => p.id === 'mod_macedonian');
    assert.ok(mkPie && mkPie.distance < 0.015, `mod_macedonian Migration fit degraded: ${mkPie?.distance}`);
    assert.ok((mkPie.slices.find(s => s.key === 'Southern Early Slavic (Sclaveni)')?.share ?? 0) >= 0.3);

    const kEmpty = g25.solveMultiChannelKrigingGrids([], 2, 'europe', { gridSize: { cols: 24, rows: 16 } });
    let emptyLandNan = 0;
    for (let i = 0; i < kEmpty.landMask.length; i++) {
      if (kEmpty.landMask[i] && (!Number.isFinite(kEmpty.channelGrids[0][i]) || !Number.isFinite(kEmpty.channelGrids[1][i]))) {
        emptyLandNan += 1;
      }
    }
    assert.equal(emptyLandNan, 0, `Empty n=0 Kriging produced ${emptyLandNan} NaN land cells`);

    // H5-A-08: Iberian zero AADR sample duplicates + Porto Celtiberian (not Turdetani)
    const iaIb = ext.ALL_ANCIENT_COHORTS.filter(
      c => c.epoch === 'iron_age' && c.worldScope === 'europe' && ['Celtiberian', 'Aquitanian (Vasconic)', 'Turdetani (Tartessian)', 'Mediterranean Iberian'].includes(c.subgroup),
    );
    for (const sg of ['Celtiberian', 'Aquitanian (Vasconic)', 'Turdetani (Tartessian)', 'Mediterranean Iberian']) {
      const seen = new Set();
      for (const c of iaIb.filter(x => x.subgroup === sg)) {
        const hit = c.display.match(/\bI\d{4,6}\b/);
        if (hit) {
          assert.equal(seen.has(hit[0]), false, `Duplicate AADR ID ${hit[0]} in ${sg}`);
          seen.add(hit[0]);
        }
      }
    }
    const euIaPeriph = getHYB('modern', 'iron_age', 'europe', 'subgroup', 'europe', true);
    assert.equal(sampleCell(euIaPeriph, -8.6, 41.5, true)?.primary, 'Celtiberian', 'Porto must pin to Celtiberian, not Turdetani');
    assert.equal(sampleCell(euIaPeriph, -5.5, 37.4, true)?.primary, 'Turdetani (Tartessian)', 'Seville must remain Turdetani');

    // H5-A-09: Mode 07 RGB Blend excludes minority diaspora enclaves (Erfurt Central Germany totalWeight >= 0.72)
    const rgbErfurt = g25.computeRgbBlendMap(
      'medieval',
      'medieval',
      'europe',
      ['Medieval Western Euro', 'Medieval Slavic & Rus', 'Viking / Norse'],
      {
        granularity: 'parent',
        worldScope: 'europe',
        includePeriphery: false,
        metric: 'admixture',
        adcPenalty: 0.25,
        knownGroupPinning: true,
        ...euCore,
      },
    );
    const erfC = Math.round(((11.03 - rgbErfurt.bounds.minLon) / (rgbErfurt.bounds.maxLon - rgbErfurt.bounds.minLon)) * (rgbErfurt.cols - 1));
    const erfR = Math.round(((rgbErfurt.bounds.maxLat - 50.98) / (rgbErfurt.bounds.maxLat - rgbErfurt.bounds.minLat)) * (rgbErfurt.rows - 1));
    const erfIdx = erfR * rgbErfurt.cols + erfC;
    assert.ok(rgbErfurt.totalWeightGrid[erfIdx] >= 0.72, `Mode 07 Erfurt totalWeight diluted by diaspora to ${rgbErfurt.totalWeightGrid[erfIdx]}`);

    // H5-A-10: Palette uniqueness (0 hex duplicates), dark-mode lightness floor (L* >= 21.5), and WCAG AA >= 4.5
    const sw = g25.CANONICAL_GROUP_SWATCHES;
    const swEntries = Object.entries(sw);
    const seenHex = new Map();
    for (const [k, v] of swEntries) {
      assert.ok(!seenHex.has(v.color), `Duplicate swatch hex ${v.color}: ${seenHex.get(v.color)} vs ${k}`);
      seenHex.set(v.color, k);
      assert.ok(contrastRatio(v.color, v.ink) >= 4.5, `WCAG AA failed for ${k}`);
      const rL = parseInt(v.color.slice(1, 3), 16) / 255;
      const gL = parseInt(v.color.slice(3, 5), 16) / 255;
      const bL = parseInt(v.color.slice(5, 7), 16) / 255;
      const lin = x => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
      const y = 0.2126 * lin(rL) + 0.7152 * lin(gL) + 0.0722 * lin(bL);
      const lStar = 116 * (y > 0.008856 ? Math.cbrt(y) : 7.787 * y + 16 / 116) - 16;
      assert.ok(lStar >= 21.5, `Near-black swatch ${k} (${v.color}) has L*=${lStar.toFixed(1)} < 21.5`);
    }

    // H5-A-11: Cold 200x120 World subgroup Hybrid latency ceiling
    g25.clearKrigingCache();
    g25.clearMapPiesCache();
    const tw0 = performance.now();
    const worldHyb = g25.computeHybridTerritoryMap('modern', 'iron_age', 'world', {
      granularity: 'subgroup',
      worldScope: 'global',
      includePeriphery: false,
      adcPenalty: 0.25,
      knownGroupPinning: true,
      ...globB,
    });
    const worldMs = performance.now() - tw0;
    const worldCap = isCov ? 6000 : 1800;
    assert.ok(worldHyb.cols === 440 && worldHyb.rows === 220);
    assert.ok(worldMs < worldCap, `Cold 440x220 World subgroup Hybrid took ${worldMs.toFixed(1)} ms >= ${worldCap} ms`);

    // Code-review regression lock-ins (CODE-H1..L2)
    // CODE-H1: fitAdmixture rehydrates full orderedGroups shares and ensembleSpread when pincer guard prunes
    const orderedIa = euIaSubSrcs.map(s => s.group);
    const polFull = g25.fitAdmixture(euIaSubSrcs, findPop('mod_polish').coords, 'Polish', 0.25, orderedIa);
    assert.equal(polFull.shares.length, orderedIa.length, 'fitAdmixture must preserve full shares length after pincer prune');
    assert.equal(polFull.ensembleSpread.length, orderedIa.length, 'fitAdmixture must preserve full ensembleSpread length after pincer prune');
    assert.deepEqual(polFull.shares.map(s => s.group), orderedIa);

    // CODE-H2: underscore-delimited G25 labels abstain cleanly on admixed/diaspora targets (including Cape Coloured variants)
    for (const label of ['xmod_afrikaner', 'Afrikaner_(n=66)', 'xmod_cape_coloured', 'Cape_Coloured', 'Cape Coloured']) {
      const afU = g25.fitAdmixture(globMigSrcs, afrikaner.coords, label, 0.25);
      assert.ok(Math.abs(afU.distance - afOff.distance) < 1e-4, `Admixed label ${label} must abstain: ${afU.distance} vs ${afOff.distance}`);
    }

    // CODE-M1: fitAdmixture 3-tier fallback matches computeMapAncestryPies on Europe periph=true (mod_ua_kyiv)
    const euIaPeriphSrcs = g25
      .buildGroupCentroids('iron_age', 'subgroup', { worldScope: 'europe', includePeriphery: true, ...euPeriph })
      .map(c => ({ id: c.group, group: c.group, coords: c.coords }));
    const kyiv = findPop('mod_ua_kyiv');
    assert.ok(kyiv);
    const kyivFit = g25.fitAdmixture(euIaPeriphSrcs, kyiv.coords, kyiv.display, 0.25);
    assert.ok((kyivFit.shares.find(s => s.group === 'Thracian')?.share ?? 0) <= 0.05, 'mod_ua_kyiv fitAdmixture periph=true Thracian > 5%');

    // CODE-M2: Stage-2 Kriging folding is invariant to channel permutation
    const bg60 = Array.from({ length: 60 }, (_, idx) => ({
      lon: -10 + (idx % 10) * 5,
      lat: 36 + Math.floor(idx / 10) * 4,
      values: [0.34, 0.33, 0.33],
      weight: 1,
    }));
    const kOrdA = g25.solveMultiChannelKrigingGrids(
      [...bg60, { lon: 10.8, lat: 48.6, values: [1, 0, 0], weight: 100 }, { lon: 10.8, lat: 49.0, values: [0, 1, 0], weight: 30 }, { lon: 10.8, lat: 48.2, values: [0, 0, 1], weight: 40 }],
      3,
      'world',
      { gridSize: { cols: 24, rows: 16 }, farFieldIdw: true },
    );
    const kOrdB = g25.solveMultiChannelKrigingGrids(
      [...bg60, { lon: 10.8, lat: 48.6, values: [1, 0, 0], weight: 100 }, { lon: 10.8, lat: 49.0, values: [0, 0, 1], weight: 30 }, { lon: 10.8, lat: 48.2, values: [0, 1, 0], weight: 40 }],
      3,
      'world',
      { gridSize: { cols: 24, rows: 16 }, farFieldIdw: true },
    );
    assert.equal(kOrdA.anchorCount, kOrdB.anchorCount, 'Stage-2 folding anchorCount must be channel-order invariant');
    let maxPermDiff = 0;
    for (let i = 0; i < kOrdA.landMask.length; i++) {
      if (!kOrdA.landMask[i]) continue;
      const d0 = Math.abs(kOrdA.channelGrids[0][i] - kOrdB.channelGrids[0][i]);
      const d1 = Math.abs(kOrdA.channelGrids[1][i] - kOrdB.channelGrids[2][i]);
      if (d0 > maxPermDiff) maxPermDiff = d0;
      if (d1 > maxPermDiff) maxPermDiff = d1;
    }
    assert.ok(maxPermDiff < 1e-9, `Stage-2 Kriging channel-order divergence: ${maxPermDiff}`);

    // CODE-M3: computePeopleGroupTerritories mirrors 6.0 deg single-composite country suppression on modern_2026 (mod_uzbek suppressed)
    const mod2026Pops = g25.buildAlternativeModernPopulations('modern_2026', g25.MODERN_POPULATIONS);
    const pg2026 = g25.computePeopleGroupTerritories('modern', 'subgroup', 'world', {
      worldScope: 'global',
      gridSize: { cols: 48, rows: 32 },
      populations: mod2026Pops,
      extraModern: globB.extraModern,
    });
    const uzbekSite = pg2026.groups.flatMap(gr => gr.sites).find(s => s.id === 'mod_uzbek');
    assert.equal(uzbekSite, undefined, 'mod_uzbek must be suppressed by m2026_uz_central_asia in People Group Territories');
    const quechuaSite = pg2026.groups.flatMap(gr => gr.sites).find(s => s.id === 'mod_quechua');
    assert.ok(quechuaSite, 'mod_quechua must remain preserved under multi-country Peru/Ecuador 2026 composite');

    // H9-A-01 & H9-A-02 (v2.6.2): modern_2026 G3 checkpoints for Iran, Pakistan, Myanmar, and Sudan (PG & Hybrid)
    const menaB = bundleFor('mena', false);
    const menaPB = bundleFor('mena', true);
    const saB = bundleFor('south_asia', false);
    const saPB = bundleFor('south_asia', true);
    const seaB = bundleFor('southeast_asia', false);
    const afB = bundleFor('sub_saharan_africa', false);

    const pg26Mena = g25.computePeopleGroupTerritories('modern', 'subgroup', 'mena', {
      worldScope: 'mena', includePeriphery: false, populations: mod2026Pops, extraModern: menaB.extraModern,
    });
    const pg26MenaP = g25.computePeopleGroupTerritories('modern', 'subgroup', 'mena', {
      worldScope: 'mena', includePeriphery: true, populations: mod2026Pops, extraModern: menaPB.extraModern,
    });
    const pg26MenaBaseOnly = g25.computePeopleGroupTerritories('modern', 'subgroup', 'mena', {
      worldScope: 'mena', includePeriphery: false, populations: mod2026Pops,
    });
    const pg26Sa = g25.computePeopleGroupTerritories('modern', 'subgroup', 'south_asia', {
      worldScope: 'south_asia', includePeriphery: false, populations: mod2026Pops, extraModern: saB.extraModern,
    });
    const pg26SaP = g25.computePeopleGroupTerritories('modern', 'subgroup', 'south_asia', {
      worldScope: 'south_asia', includePeriphery: true, populations: mod2026Pops, extraModern: saPB.extraModern,
    });
    const pg26Sea = g25.computePeopleGroupTerritories('modern', 'subgroup', 'southeast_asia', {
      worldScope: 'southeast_asia', includePeriphery: false, populations: mod2026Pops, extraModern: seaB.extraModern,
    });
    const pg26Af = g25.computePeopleGroupTerritories('modern', 'subgroup', 'sub_saharan_africa', {
      worldScope: 'sub_saharan_africa', includePeriphery: false, populations: mod2026Pops, extraModern: afB.extraModern,
    });
    const pg26GlobFull = g25.computePeopleGroupTerritories('modern', 'subgroup', 'world', {
      worldScope: 'global', includePeriphery: false, populations: mod2026Pops, extraModern: globB.extraModern,
    });

    // H9-A-01: Iran (Shiraz, Kerman, Bandar Abbas, Mashhad) & Pakistan (Karachi, Hyderabad, Quetta) stay authentic
    for (const [grid, label] of [
      [pg26Mena, 'mena'],
      [pg26MenaP, 'mena periph'],
      [pg26MenaBaseOnly, 'mena base-only'],
      [pg26GlobFull, 'global'],
    ]) {
      assert.equal(sampleCell(grid, 52.58, 29.59, false)?.primary, 'Western Iranic & Kurdish', `modern_2026 Shiraz (${label}) must stay Western Iranic & Kurdish`);
      assert.equal(sampleCell(grid, 57.08, 30.28, false)?.primary, 'Western Iranic & Kurdish', `modern_2026 Kerman (${label}) must stay Western Iranic & Kurdish`);
    }
    assert.equal(sampleCell(pg26Mena, 56.28, 27.19, false)?.primary, 'Western Iranic & Kurdish', 'modern_2026 Bandar Abbas must stay Western Iranic & Kurdish');
    assert.equal(sampleCell(pg26MenaP, 59.6, 36.3, false)?.primary, 'Western Iranic & Kurdish', 'modern_2026 Mashhad must stay Western Iranic & Kurdish');
    assert.equal(sampleCell(pg26SaP, 60.86, 29.5, false)?.primary, 'Eastern Iranic & Pamir', 'modern_2026 Zahedan must stay Eastern Iranic & Pamir');

    for (const [lon, lat, city] of [
      [67.01, 24.86, 'Karachi'],
      [68.37, 25.39, 'Hyderabad Sindh'],
      [67.0, 30.18, 'Quetta'],
    ]) {
      assert.equal(sampleCell(pg26Sa, lon, lat, false)?.primary, 'Northwest Indo-Aryan & Dardic', `modern_2026 ${city} (south_asia) must stay Northwest Indo-Aryan & Dardic`);
      const pCell = sampleCell(pg26SaP, lon, lat, false)?.primary;
      assert.ok(
        pCell === 'Northwest Indo-Aryan & Dardic' || pCell === 'Eastern Iranic & Pamir',
        `modern_2026 ${city} (south_asia periph) flipped to ${pCell}`,
      );
    }
    assert.equal(sampleCell(pg26GlobFull, 67.15, 25.05, false)?.primary, 'Northwest Indo-Aryan & Dardic', 'modern_2026 Karachi (global) must stay Northwest Indo-Aryan & Dardic');

    // Mirror H9-A-01 on HybridTerritoryMap (src/advancedMaps.ts)
    const hyb26Mena = g25.computeHybridTerritoryMap('modern', 'modern', 'mena', {
      granularity: 'subgroup', worldScope: 'mena', includePeriphery: false,
      populations: mod2026Pops, extraModern: menaB.extraModern, gridSize: { cols: 96, rows: 64 },
    });
    assert.equal(sampleCell(hyb26Mena, 52.58, 29.59, true)?.primary, 'Western Iranic & Kurdish', 'modern_2026 Hybrid Shiraz must stay Western Iranic & Kurdish');
    assert.equal(sampleCell(hyb26Mena, 57.08, 30.28, true)?.primary, 'Western Iranic & Kurdish', 'modern_2026 Hybrid Kerman must stay Western Iranic & Kurdish');
    const hyb26Sa = g25.computeHybridTerritoryMap('modern', 'modern', 'south_asia', {
      granularity: 'subgroup', worldScope: 'south_asia', includePeriphery: false,
      populations: mod2026Pops, extraModern: saB.extraModern, gridSize: { cols: 96, rows: 64 },
    });
    assert.equal(sampleCell(hyb26Sa, 67.01, 24.86, true)?.primary, 'Northwest Indo-Aryan & Dardic', 'modern_2026 Hybrid Karachi must stay Northwest Indo-Aryan & Dardic');
    assert.equal(sampleCell(hyb26Sa, 67.0, 30.18, true)?.primary, 'Northwest Indo-Aryan & Dardic', 'modern_2026 Hybrid Quetta must stay Northwest Indo-Aryan & Dardic');

    // H9-A-02: Myanmar (Mandalay & Naypyidaw) stays Tibeto-Burman; Sudan (Dongola, El-Obeid, Khartoum) stays Sahelian/Nubian
    for (const [grid, label] of [
      [pg26Sea, 'southeast_asia'],
      [pg26SaP, 'south_asia periph'],
      [pg26GlobFull, 'global'],
    ]) {
      assert.equal(sampleCell(grid, 96.08, 21.97, false)?.primary, 'Tibeto-Burman (Mainland SEA)', `modern_2026 Mandalay (${label}) must stay Tibeto-Burman`);
      assert.equal(sampleCell(grid, 96.07, 19.76, false)?.primary, 'Tibeto-Burman (Mainland SEA)', `modern_2026 Naypyidaw (${label}) must stay Tibeto-Burman`);
    }
    for (const [grid, label] of [
      [pg26Af, 'africa'],
      [pg26GlobFull, 'global'],
    ]) {
      assert.equal(sampleCell(grid, 30.47, 19.17, false)?.primary, 'Sahelian, Nubian & Sudanese Arab', `modern_2026 Dongola (${label}) must stay Sahelian, Nubian & Sudanese Arab`);
      assert.equal(sampleCell(grid, 30.22, 13.18, false)?.primary, 'Sahelian, Nubian & Sudanese Arab', `modern_2026 El-Obeid (${label}) must stay Sahelian, Nubian & Sudanese Arab`);
      assert.equal(sampleCell(grid, 32.56, 15.5, false)?.primary, 'Sahelian, Nubian & Sudanese Arab', `modern_2026 Khartoum (${label}) must stay Sahelian, Nubian & Sudanese Arab`);
    }
    assert.equal(sampleCell(pg26MenaP, 30.47, 19.17, false)?.primary, 'Sahelian, Nubian & Sudanese Arab', 'modern_2026 Dongola (mena periph) must stay Sahelian, Nubian & Sudanese Arab');

    // CODE-L1: hybridMaxLeadGap: 0 cleanly disables parent-coherence hybrid promotion
    const noHyb = g25.computeHybridTerritoryMap('modern', 'migration', 'europe', {
      granularity: 'subgroup',
      worldScope: 'europe',
      includePeriphery: false,
      adcPenalty: 0.25,
      knownGroupPinning: true,
      hybridMaxLeadGap: 0,
      gridSize: { cols: 48, rows: 32 },
      ...euCore,
    });
    let hybZeroCount = 0;
    for (let i = 0; i < noHyb.isHybridGrid.length; i++) if (noHyb.isHybridGrid[i]) hybZeroCount += 1;
    assert.equal(hybZeroCount, 0, `Expected 0 hybrid cells with hybridMaxLeadGap: 0, got ${hybZeroCount}`);

    // CODE-L2: solveCentroidSimplex fails closed on all-masked excludedMask or lowerBounds conflict
    const smallPrep = g25.prepareCentroidSimplex(euIaSubSrcs.slice(0, 5));
    assert.throws(
      () => g25.solveCentroidSimplex(smallPrep, findPop('mod_polish').coords, 0.25, undefined, new Uint8Array(5).fill(1)),
      RangeError,
    );
    const conflictMask = new Uint8Array(5);
    conflictMask[0] = 1;
    assert.throws(
      () => g25.solveCentroidSimplex(smallPrep, findPop('mod_polish').coords, 0.25, { [euIaSubSrcs[0].group]: 0.4 }, conflictMask),
      RangeError,
    );
    // R2-M1: masked solveCentroidSimplex maintains KKT dualityGap <= 1e-11 on restricted simplex
    const fullEuPrep = g25.prepareCentroidSimplex(euIaSubSrcs);
    const thrMask = new Uint8Array(euIaSubSrcs.length);
    thrMask[euIaSubSrcs.findIndex(s => s.group === 'Thracian')] = 1;
    const maskedSol = g25.solveCentroidSimplex(fullEuPrep, findPop('mod_polish').coords, 0.25, undefined, thrMask);
    assert.ok(maskedSol.dualityGap <= 1e-11, `Masked dualityGap violated KKT bound: ${maskedSol.dualityGap}`);
  });
});
