import type { CorridorDefinition, CorridorRegion, NearbyCityOption, SponsorPreset } from '../types/bus';

export const REGION_VIEWS: { id: CorridorRegion | 'All'; label: string; center: [number, number]; zoom: number }[] = [
  { id: 'All', label: 'All India', center: [22.3, 80.2], zoom: 4.75 },
  { id: 'South', label: 'South', center: [13.5, 78.2], zoom: 6.25 },
  { id: 'West', label: 'West', center: [20.5, 73.2], zoom: 6.25 },
  { id: 'North', label: 'North', center: [30.1, 76.2], zoom: 6.25 },
  { id: 'Central', label: 'Central', center: [22.6, 79.4], zoom: 6 },
  { id: 'East', label: 'East', center: [22.4, 86.2], zoom: 6.25 },
  { id: 'Northeast', label: 'Northeast', center: [26.4, 88.2], zoom: 6.5 },
];

export const CORRIDOR_DEFINITIONS: CorridorDefinition[] = [
  // 1. SOUTH & EAST COAST (NH-16)
  {
    id: 'nh16-east',
    name: 'Visakhapatnam–Eluru–Vijayawada–Chennai',
    highway: 'NH-16',
    regionLabel: 'Andhra Coast',
    region: 'South',
    color: '#38bdf8',
    focusCenter: [16.51, 80.95],
    focusZoom: 8.5,
    points: [
      [17.6868, 83.2185], // Visakhapatnam
      [17.521, 83.058],   // Anakapalle
      [17.358, 82.551],   // Tuni
      [17.163, 82.164],   // Annavaram
      [17.0005, 81.804],  // Rajahmundry
      [16.863, 81.662],   // Kovvur
      [16.809, 81.529],   // Tadepalligudem
      [16.7107, 81.0952], // Eluru
      [16.625, 80.955],   // Hanuman Junction
      [16.5062, 80.648],  // Vijayawada
      [16.3067, 80.4365], // Guntur
      [15.5057, 80.0499], // Ongole
      [14.4426, 79.9865], // Nellore
      [13.688, 79.972],   // Sullurpeta
      [13.0827, 80.2707], // Chennai
    ],
    stops: [
      { id: 'vskp', name: 'Visakhapatnam', shortCode: 'VSKP', lat: 17.6868, lng: 83.2185, isMajorHub: true },
      { id: 'rjy', name: 'Rajahmundry', shortCode: 'RJY', lat: 17.0005, lng: 81.804, isMajorHub: true },
      { id: 'tpg', name: 'Tadepalligudem', shortCode: 'TPG', lat: 16.809, lng: 81.529 },
      { id: 'elr', name: 'Eluru', shortCode: 'ELR', lat: 16.7107, lng: 81.0952, isMajorHub: true },
      { id: 'bza', name: 'Vijayawada', shortCode: 'BZA', lat: 16.5062, lng: 80.648, isMajorHub: true },
      { id: 'gnt', name: 'Guntur', shortCode: 'GNT', lat: 16.3067, lng: 80.4365, isMajorHub: true },
      { id: 'ong', name: 'Ongole', shortCode: 'OGL', lat: 15.5057, lng: 80.0499 },
      { id: 'nlr', name: 'Nellore', shortCode: 'NLR', lat: 14.4426, lng: 79.9865, isMajorHub: true },
      { id: 'chn-16', name: 'Chennai CMBT', shortCode: 'MAA', lat: 13.0827, lng: 80.2707, isMajorHub: true },
    ],
  },
  // 2. DECCAN TRUNK (NH-65)
  {
    id: 'nh65-deccan',
    name: 'Vijayawada–Hyderabad–Pune',
    highway: 'NH-65',
    regionLabel: 'Deccan Trunk',
    region: 'South',
    color: '#2dd4bf',
    focusCenter: [17.15, 79.35],
    focusZoom: 7.5,
    points: [
      [16.5062, 80.648],  // Vijayawada
      [16.995, 79.972],   // Kodad
      [17.1439, 79.6239], // Suryapet
      [17.246, 78.922],   // Choutuppal
      [17.385, 78.4867],  // Hyderabad
      [17.682, 77.606],   // Zaheerabad
      [17.6599, 75.9064], // Solapur
      [18.112, 74.912],   // Indapur
      [18.5204, 73.8567], // Pune
    ],
    stops: [
      { id: 'bza-65', name: 'Vijayawada', shortCode: 'BZA', lat: 16.5062, lng: 80.648, isMajorHub: true },
      { id: 'kdd', name: 'Kodad', shortCode: 'KDD', lat: 16.995, lng: 79.972 },
      { id: 'srpt', name: 'Suryapet', shortCode: 'SRPT', lat: 17.1439, lng: 79.6239, isMajorHub: true },
      { id: 'hyd', name: 'Hyderabad MGBS', shortCode: 'HYD', lat: 17.385, lng: 78.4867, isMajorHub: true },
      { id: 'zbd', name: 'Zaheerabad', shortCode: 'ZBD', lat: 17.682, lng: 77.606 },
      { id: 'slp', name: 'Solapur', shortCode: 'SLP', lat: 17.6599, lng: 75.9064, isMajorHub: true },
      { id: 'pnq-65', name: 'Pune Swargate', shortCode: 'PNQ', lat: 18.5204, lng: 73.8567, isMajorHub: true },
    ],
  },
  // 3. MUMBAI–PUNE EXPRESSWAY
  {
    id: 'nh48-mp',
    name: 'Mumbai–Pune Expressway',
    highway: 'NH-48 / MPEW',
    regionLabel: 'Western Ghats',
    region: 'West',
    color: '#a78bfa',
    focusCenter: [18.8, 73.38],
    focusZoom: 9,
    points: [
      [19.076, 72.8777],  // Mumbai Dadar
      [18.9894, 73.1175], // Panvel
      [18.7546, 73.4062], // Lonavala
      [18.672, 73.681],   // Talegaon
      [18.5204, 73.8567], // Pune
    ],
    stops: [
      { id: 'bom', name: 'Mumbai Dadar', shortCode: 'BOM', lat: 19.076, lng: 72.8777, isMajorHub: true },
      { id: 'pvl', name: 'Panvel', shortCode: 'PVL', lat: 18.9894, lng: 73.1175 },
      { id: 'lnv', name: 'Lonavala', shortCode: 'LNV', lat: 18.7546, lng: 73.4062, isMajorHub: true },
      { id: 'pnq', name: 'Pune Station', shortCode: 'PNQ', lat: 18.5204, lng: 73.8567, isMajorHub: true },
    ],
  },
  // 4. BENGALURU–CHENNAI
  {
    id: 'nh48-bc',
    name: 'Bengaluru–Chennai',
    highway: 'NH-48',
    regionLabel: 'Southern Tech Belt',
    region: 'South',
    color: '#60a5fa',
    focusCenter: [12.95, 78.95],
    focusZoom: 8,
    points: [
      [12.9716, 77.5946], // Bengaluru
      [12.7409, 77.8253], // Hosur
      [12.5186, 78.2137], // Krishnagiri
      [12.9165, 79.1325], // Vellore
      [12.8342, 79.7036], // Kanchipuram
      [13.0827, 80.2707], // Chennai
    ],
    stops: [
      { id: 'blr', name: 'Bengaluru Kempegowda', shortCode: 'BLR', lat: 12.9716, lng: 77.5946, isMajorHub: true },
      { id: 'hsr', name: 'Hosur', shortCode: 'HSR', lat: 12.7409, lng: 77.8253 },
      { id: 'kgi', name: 'Krishnagiri', shortCode: 'KGI', lat: 12.5186, lng: 78.2137, isMajorHub: true },
      { id: 'vlr', name: 'Vellore', shortCode: 'VLR', lat: 12.9165, lng: 79.1325, isMajorHub: true },
      { id: 'kcp', name: 'Kanchipuram', shortCode: 'KCP', lat: 12.8342, lng: 79.7036 },
      { id: 'chn-bc', name: 'Chennai Koyambedu', shortCode: 'MAA', lat: 13.0827, lng: 80.2707, isMajorHub: true },
    ],
  },
  // 5. DELHI–JAIPUR
  {
    id: 'nh48-dj',
    name: 'Delhi–Jaipur',
    highway: 'NH-48',
    regionLabel: 'Golden Triangle',
    region: 'North',
    color: '#fb923c',
    focusCenter: [27.78, 76.48],
    focusZoom: 8,
    points: [
      [28.6139, 77.209],  // Delhi
      [28.4595, 77.0266], // Gurugram
      [27.9889, 76.3827], // Neemrana
      [27.698, 76.191],   // Kotputli
      [27.388, 75.959],   // Shahpura
      [26.9124, 75.7873], // Jaipur
    ],
    stops: [
      { id: 'del', name: 'Delhi Kashmere Gate', shortCode: 'DEL', lat: 28.6139, lng: 77.209, isMajorHub: true },
      { id: 'ggn', name: 'Gurugram IFFCO', shortCode: 'GGN', lat: 28.4595, lng: 77.0266, isMajorHub: true },
      { id: 'nmr', name: 'Neemrana', shortCode: 'NMR', lat: 27.9889, lng: 76.3827 },
      { id: 'shp', name: 'Shahpura', shortCode: 'SHP', lat: 27.388, lng: 75.959 },
      { id: 'jai', name: 'Jaipur Sindhi Camp', shortCode: 'JAI', lat: 26.9124, lng: 75.7873, isMajorHub: true },
    ],
  },
  // 6. HYDERABAD–BENGALURU
  {
    id: 'nh44-hb',
    name: 'Hyderabad–Bengaluru',
    highway: 'NH-44',
    regionLabel: 'South–Central Spine',
    region: 'South',
    color: '#34d399',
    focusCenter: [15.18, 77.82],
    focusZoom: 7,
    points: [
      [17.385, 78.4867],  // Hyderabad
      [16.762, 78.141],   // Jadcherla
      [15.8281, 78.0373], // Kurnool
      [14.6819, 77.6006], // Anantapur
      [13.4355, 77.7315], // Chikkaballapur
      [12.9716, 77.5946], // Bengaluru
    ],
    stops: [
      { id: 'hyd-44', name: 'Hyderabad MGBS', shortCode: 'HYD', lat: 17.385, lng: 78.4867, isMajorHub: true },
      { id: 'jdc', name: 'Jadcherla', shortCode: 'JDC', lat: 16.762, lng: 78.141 },
      { id: 'krn', name: 'Kurnool', shortCode: 'KRN', lat: 15.8281, lng: 78.0373, isMajorHub: true },
      { id: 'atp', name: 'Anantapur', shortCode: 'ATP', lat: 14.6819, lng: 77.6006, isMajorHub: true },
      { id: 'blr-44', name: 'Bengaluru Hebbal', shortCode: 'BLR', lat: 12.9716, lng: 77.5946, isMajorHub: true },
    ],
  },
  // 7. WEST CORRIDOR (JAIPUR–AHMEDABAD–MUMBAI)
  {
    id: 'nh48-west',
    name: 'Jaipur–Ahmedabad–Mumbai',
    highway: 'NH-48 West',
    regionLabel: 'Western Trunk',
    region: 'West',
    color: '#f59e0b',
    focusCenter: [22.9, 73.1],
    focusZoom: 6.25,
    points: [
      [26.9124, 75.7873], // Jaipur
      [26.4499, 74.6399], // Ajmer
      [25.3407, 74.6313], // Bhilwara
      [24.5854, 73.7125], // Udaipur
      [23.597, 72.969],   // Himatnagar
      [23.0225, 72.5714], // Ahmedabad
      [22.3072, 73.1812], // Vadodara
      [21.1702, 72.8311], // Surat
      [20.3893, 72.9106], // Vapi
      [19.076, 72.8777],  // Mumbai
    ],
    stops: [
      { id: 'jai-w', name: 'Jaipur', shortCode: 'JAI', lat: 26.9124, lng: 75.7873, isMajorHub: true },
      { id: 'aji', name: 'Ajmer', shortCode: 'AII', lat: 26.4499, lng: 74.6399 },
      { id: 'udr', name: 'Udaipur', shortCode: 'UDR', lat: 24.5854, lng: 73.7125, isMajorHub: true },
      { id: 'amd', name: 'Ahmedabad Geeta Mandir', shortCode: 'AMD', lat: 23.0225, lng: 72.5714, isMajorHub: true },
      { id: 'bdq', name: 'Vadodara', shortCode: 'BDQ', lat: 22.3072, lng: 73.1812, isMajorHub: true },
      { id: 'stv', name: 'Surat', shortCode: 'STV', lat: 21.1702, lng: 72.8311, isMajorHub: true },
      { id: 'vpi', name: 'Vapi', shortCode: 'VPI', lat: 20.3893, lng: 72.9106 },
      { id: 'bom-w', name: 'Mumbai Borivali', shortCode: 'BOM', lat: 19.076, lng: 72.8777, isMajorHub: true },
    ],
  },
  // 8. NORTH SPINE (JAMMU–AMRITSAR–DELHI)
  {
    id: 'nh44-north',
    name: 'Jammu–Amritsar–Delhi',
    highway: 'NH-44 North',
    regionLabel: 'Punjab–J&K',
    region: 'North',
    color: '#38bdf8',
    focusCenter: [31.2, 75.6],
    focusZoom: 6.5,
    points: [
      [32.7266, 74.857],  // Jammu
      [32.2733, 75.6522], // Pathankot
      [31.634, 74.8723],  // Amritsar
      [31.326, 75.5762],  // Jalandhar
      [30.901, 75.8573],  // Ludhiana
      [30.3782, 76.7767], // Ambala
      [29.6857, 76.9905], // Karnal
      [29.3909, 76.9635], // Panipat
      [28.6139, 77.209],  // Delhi
    ],
    stops: [
      { id: 'ixj', name: 'Jammu ISBT', shortCode: 'IXJ', lat: 32.7266, lng: 74.857, isMajorHub: true },
      { id: 'ptk', name: 'Pathankot', shortCode: 'PTK', lat: 32.2733, lng: 75.6522 },
      { id: 'atq', name: 'Amritsar', shortCode: 'ATQ', lat: 31.634, lng: 74.8723, isMajorHub: true },
      { id: 'juc', name: 'Jalandhar', shortCode: 'JUC', lat: 31.326, lng: 75.5762 },
      { id: 'ldh', name: 'Ludhiana', shortCode: 'LDH', lat: 30.901, lng: 75.8573, isMajorHub: true },
      { id: 'amb-n', name: 'Ambala', shortCode: 'UMB', lat: 30.3782, lng: 76.7767 },
      { id: 'pnl', name: 'Panipat', shortCode: 'PNP', lat: 29.3909, lng: 76.9635 },
      { id: 'del-n', name: 'Delhi ISBT', shortCode: 'DEL', lat: 28.6139, lng: 77.209, isMajorHub: true },
    ],
  },
  // 9. HIMACHAL MOUNTAIN CORRIDOR (DELHI–CHANDIGARH–SHIMLA–MANALI)
  {
    id: 'nh05-hills',
    name: 'Delhi–Chandigarh–Manali',
    highway: 'NH-44 / NH-03',
    regionLabel: 'Himalayan Circuit',
    region: 'North',
    color: '#c084fc',
    focusCenter: [31.2, 77.1],
    focusZoom: 7,
    points: [
      [28.6139, 77.209],  // Delhi
      [29.6857, 76.9905], // Karnal
      [30.7333, 76.7794], // Chandigarh
      [31.1048, 77.1734], // Shimla
      [31.7087, 76.932],  // Mandi
      [31.9579, 77.1095], // Kullu
      [32.2432, 77.1892], // Manali
    ],
    stops: [
      { id: 'del-h', name: 'Delhi Majnu Ka Tila', shortCode: 'DEL', lat: 28.6139, lng: 77.209, isMajorHub: true },
      { id: 'ixc', name: 'Chandigarh Sector 43', shortCode: 'IXC', lat: 30.7333, lng: 76.7794, isMajorHub: true },
      { id: 'sml', name: 'Shimla Tutikandi', shortCode: 'SML', lat: 31.1048, lng: 77.1734, isMajorHub: true },
      { id: 'mnd', name: 'Mandi', shortCode: 'MND', lat: 31.7087, lng: 76.932 },
      { id: 'kll', name: 'Kullu', shortCode: 'KUU', lat: 31.9579, lng: 77.1095 },
      { id: 'mnl', name: 'Manali Mall Road', shortCode: 'MNL', lat: 32.2432, lng: 77.1892, isMajorHub: true },
    ],
  },
  // 10. GRAND TRUNK (DELHI–VARANASI–KOLKATA)
  {
    id: 'nh19-gangetic',
    name: 'Delhi–Varanasi–Kolkata',
    highway: 'NH-19',
    regionLabel: 'Gangetic Belt',
    region: 'East',
    color: '#fbbf24',
    focusCenter: [25.1, 82.8],
    focusZoom: 5.75,
    points: [
      [28.6139, 77.209],  // Delhi
      [27.1767, 78.0081], // Agra
      [26.4499, 80.3319], // Kanpur
      [25.4358, 81.8463], // Prayagraj
      [25.3176, 82.9739], // Varanasi
      [24.7914, 85.0002], // Gaya
      [23.7957, 86.4304], // Dhanbad
      [23.6739, 86.9524], // Asansol
      [22.5726, 88.3639], // Kolkata
    ],
    stops: [
      { id: 'del-e', name: 'Delhi Anand Vihar', shortCode: 'DEL', lat: 28.6139, lng: 77.209, isMajorHub: true },
      { id: 'agr', name: 'Agra', shortCode: 'AGR', lat: 27.1767, lng: 78.0081, isMajorHub: true },
      { id: 'knp', name: 'Kanpur', shortCode: 'CNB', lat: 26.4499, lng: 80.3319, isMajorHub: true },
      { id: 'pry', name: 'Prayagraj', shortCode: 'PRYJ', lat: 25.4358, lng: 81.8463 },
      { id: 'vns', name: 'Varanasi', shortCode: 'VNS', lat: 25.3176, lng: 82.9739, isMajorHub: true },
      { id: 'gay', name: 'Gaya', shortCode: 'GAYA', lat: 24.7914, lng: 85.0002 },
      { id: 'dhn-e', name: 'Dhanbad', shortCode: 'DHN', lat: 23.7957, lng: 86.4304, isMajorHub: true },
      { id: 'ccu-19', name: 'Kolkata Esplanade', shortCode: 'CCU', lat: 22.5726, lng: 88.3639, isMajorHub: true },
    ],
  },
  // 11. ODISHA–BENGAL COAST (KOLKATA–BHUBANESWAR–VISAKHAPATNAM)
  {
    id: 'nh16-east-north',
    name: 'Kolkata–Bhubaneswar–Visakhapatnam',
    highway: 'NH-16 East',
    regionLabel: 'Eastern Coast',
    region: 'East',
    color: '#22d3ee',
    focusCenter: [20.1, 85.7],
    focusZoom: 6.25,
    points: [
      [22.5726, 88.3639], // Kolkata
      [22.346, 87.232],   // Kharagpur
      [21.4934, 86.9135], // Balasore
      [20.4625, 85.883],  // Cuttack
      [20.2961, 85.8245], // Bhubaneswar
      [19.3149, 84.7941], // Berhampur
      [18.2949, 83.8938], // Srikakulam
      [17.6868, 83.2185], // Visakhapatnam
    ],
    stops: [
      { id: 'ccu-16', name: 'Kolkata Babughat', shortCode: 'CCU', lat: 22.5726, lng: 88.3639, isMajorHub: true },
      { id: 'kgp', name: 'Kharagpur', shortCode: 'KGP', lat: 22.346, lng: 87.232 },
      { id: 'bls', name: 'Balasore', shortCode: 'BLS', lat: 21.4934, lng: 86.9135 },
      { id: 'ctc', name: 'Cuttack', shortCode: 'CTC', lat: 20.4625, lng: 85.883 },
      { id: 'bbi', name: 'Bhubaneswar Baramunda', shortCode: 'BBI', lat: 20.2961, lng: 85.8245, isMajorHub: true },
      { id: 'bam', name: 'Berhampur', shortCode: 'BAM', lat: 19.3149, lng: 84.7941 },
      { id: 'vskp-n', name: 'Visakhapatnam', shortCode: 'VSKP', lat: 17.6868, lng: 83.2185, isMajorHub: true },
    ],
  },
  // 12. CENTRAL NORTH–SOUTH SPINE (DELHI–AGRA–NAGPUR–HYDERABAD)
  {
    id: 'nh44-central',
    name: 'Delhi–Gwalior–Nagpur–Hyderabad',
    highway: 'NH-44 Central',
    regionLabel: 'Heartland Spine',
    region: 'Central',
    color: '#4ade80',
    focusCenter: [22.1, 78.6],
    focusZoom: 5.75,
    points: [
      [28.6139, 77.209],  // Delhi
      [27.1767, 78.0081], // Agra
      [26.2183, 78.1828], // Gwalior
      [25.4484, 78.5685], // Jhansi
      [23.8388, 78.7378], // Sagar
      [22.0797, 79.5435], // Seoni
      [21.1458, 79.0882], // Nagpur
      [19.6641, 78.532],  // Adilabad
      [18.6725, 78.0941], // Nizamabad
      [17.385, 78.4867],  // Hyderabad
    ],
    stops: [
      { id: 'del-c', name: 'Delhi', shortCode: 'DEL', lat: 28.6139, lng: 77.209, isMajorHub: true },
      { id: 'gwl', name: 'Gwalior', shortCode: 'GWL', lat: 26.2183, lng: 78.1828, isMajorHub: true },
      { id: 'jhs', name: 'Jhansi', shortCode: 'JHS', lat: 25.4484, lng: 78.5685 },
      { id: 'sgr', name: 'Sagar', shortCode: 'SGO', lat: 23.8388, lng: 78.7378 },
      { id: 'nag', name: 'Nagpur Ganeshpeth', shortCode: 'NAG', lat: 21.1458, lng: 79.0882, isMajorHub: true },
      { id: 'adb', name: 'Adilabad', shortCode: 'ADB', lat: 19.6641, lng: 78.532 },
      { id: 'hyd-c', name: 'Hyderabad Jubilee', shortCode: 'HYD', lat: 17.385, lng: 78.4867, isMajorHub: true },
    ],
  },
  // 13. CENTRAL WEST–EAST (MUMBAI–NAGPUR–RAIPUR–KOLKATA)
  {
    id: 'nh53-cross',
    name: 'Mumbai–Nagpur–Raipur–Kolkata',
    highway: 'NH-53',
    regionLabel: 'Trans-India Link',
    region: 'Central',
    color: '#fb7185',
    focusCenter: [21.3, 81.2],
    focusZoom: 5.75,
    points: [
      [19.076, 72.8777],  // Mumbai
      [19.9975, 73.7898], // Nashik
      [20.932, 77.7796],  // Amravati
      [21.1458, 79.0882], // Nagpur
      [21.2514, 81.6296], // Raipur
      [21.4669, 83.9812], // Sambalpur
      [22.346, 87.232],   // Kharagpur
      [22.5726, 88.3639], // Kolkata
    ],
    stops: [
      { id: 'bom-53', name: 'Mumbai', shortCode: 'BOM', lat: 19.076, lng: 72.8777, isMajorHub: true },
      { id: 'nsk', name: 'Nashik', shortCode: 'ISK', lat: 19.9975, lng: 73.7898, isMajorHub: true },
      { id: 'amr', name: 'Amravati', shortCode: 'AMI', lat: 20.932, lng: 77.7796 },
      { id: 'nag-53', name: 'Nagpur', shortCode: 'NAG', lat: 21.1458, lng: 79.0882, isMajorHub: true },
      { id: 'rpr', name: 'Raipur', shortCode: 'RPR', lat: 21.2514, lng: 81.6296, isMajorHub: true },
      { id: 'sbp', name: 'Sambalpur', shortCode: 'SBP', lat: 21.4669, lng: 83.9812 },
      { id: 'ccu-53', name: 'Kolkata', shortCode: 'CCU', lat: 22.5726, lng: 88.3639, isMajorHub: true },
    ],
  },
  // 14. EAST–NORTHEAST GATEWAY (LUCKNOW–PATNA–SILIGURI–GUWAHATI)
  {
    id: 'nh27-northeast',
    name: 'Lucknow–Patna–Siliguri–Guwahati',
    highway: 'NH-27',
    regionLabel: 'Northeast Gateway',
    region: 'Northeast',
    color: '#2dd4bf',
    focusCenter: [26.2, 86.8],
    focusZoom: 6,
    points: [
      [26.8467, 80.9462], // Lucknow
      [26.7606, 83.3732], // Gorakhpur
      [25.5941, 85.1376], // Patna
      [25.7771, 87.4753], // Purnia
      [26.7271, 88.3953], // Siliguri
      [26.475, 90.556],   // Bongaigaon
      [26.1445, 91.7362], // Guwahati
    ],
    stops: [
      { id: 'lko', name: 'Lucknow Alambagh', shortCode: 'LKO', lat: 26.8467, lng: 80.9462, isMajorHub: true },
      { id: 'gkp', name: 'Gorakhpur', shortCode: 'GKP', lat: 26.7606, lng: 83.3732 },
      { id: 'pat', name: 'Patna Mithapur', shortCode: 'PAT', lat: 25.5941, lng: 85.1376, isMajorHub: true },
      { id: 'ixb', name: 'Siliguri Tenzing', shortCode: 'IXB', lat: 26.7271, lng: 88.3953, isMajorHub: true },
      { id: 'bng', name: 'Bongaigaon', shortCode: 'BNGN', lat: 26.475, lng: 90.556 },
      { id: 'gau', name: 'Guwahati ISBT', shortCode: 'GAU', lat: 26.1445, lng: 91.7362, isMajorHub: true },
    ],
  },
  // 15. KONKAN–MALABAR WEST COAST (MUMBAI–GOA–MANGALURU–KOCHI–TVM)
  {
    id: 'nh66-malabar',
    name: 'Mumbai–Goa–Kochi–Thiruvananthapuram',
    highway: 'NH-66',
    regionLabel: 'Konkan & Malabar',
    region: 'South',
    color: '#818cf8',
    focusCenter: [13.2, 75.1],
    focusZoom: 5.75,
    points: [
      [19.076, 72.8777],  // Mumbai
      [18.081, 73.421],   // Mahad
      [16.9902, 73.312],  // Ratnagiri
      [15.4909, 73.8278], // Panaji (Goa)
      [14.8185, 74.1416], // Karwar
      [12.9141, 74.856],  // Mangaluru
      [11.2588, 75.7804], // Kozhikode
      [9.9312, 76.2673],  // Kochi
      [8.5241, 76.9366],  // Thiruvananthapuram
    ],
    stops: [
      { id: 'bom-66', name: 'Mumbai Sion', shortCode: 'BOM', lat: 19.076, lng: 72.8777, isMajorHub: true },
      { id: 'rtg', name: 'Ratnagiri', shortCode: 'RTG', lat: 16.9902, lng: 73.312 },
      { id: 'goa', name: 'Panaji (Goa)', shortCode: 'GOA', lat: 15.4909, lng: 73.8278, isMajorHub: true },
      { id: 'ixe', name: 'Mangaluru', shortCode: 'IXE', lat: 12.9141, lng: 74.856, isMajorHub: true },
      { id: 'ccj', name: 'Kozhikode', shortCode: 'CCJ', lat: 11.2588, lng: 75.7804 },
      { id: 'cok', name: 'Kochi Vyttila', shortCode: 'COK', lat: 9.9312, lng: 76.2673, isMajorHub: true },
      { id: 'trv', name: 'Thiruvananthapuram', shortCode: 'TRV', lat: 8.5241, lng: 76.9366, isMajorHub: true },
    ],
  },
  // 16. DEEP SOUTH PENINSULAR (BENGALURU–SALEM–MADURAI–KANYAKUMARI)
  {
    id: 'nh44-south',
    name: 'Bengaluru–Madurai–Kanyakumari',
    highway: 'NH-44 South',
    regionLabel: 'Tamil Nadu Spine',
    region: 'South',
    color: '#34d399',
    focusCenter: [10.4, 78.0],
    focusZoom: 6.5,
    points: [
      [12.9716, 77.5946], // Bengaluru
      [12.1211, 78.1582], // Dharmapuri
      [11.6643, 78.146],  // Salem
      [10.9601, 78.0766], // Karur
      [9.9252, 78.1198],  // Madurai
      [8.7139, 77.7567],  // Tirunelveli
      [8.0883, 77.5385],  // Kanyakumari
    ],
    stops: [
      { id: 'blr-s', name: 'Bengaluru', shortCode: 'BLR', lat: 12.9716, lng: 77.5946, isMajorHub: true },
      { id: 'slm', name: 'Salem', shortCode: 'SLM', lat: 11.6643, lng: 78.146, isMajorHub: true },
      { id: 'ixm', name: 'Madurai Mattuthavani', shortCode: 'IXM', lat: 9.9252, lng: 78.1198, isMajorHub: true },
      { id: 'tnv', name: 'Tirunelveli', shortCode: 'TEN', lat: 8.7139, lng: 77.7567 },
      { id: 'cape', name: 'Kanyakumari', shortCode: 'CAPE', lat: 8.0883, lng: 77.5385, isMajorHub: true },
    ],
  },
];

export const DEMO_CITIES: NearbyCityOption[] = [
  { id: 'eluru', name: 'Eluru', state: 'Andhra Pradesh', lat: 16.7107, lng: 81.0952, corridorHint: 'NH-16' },
  { id: 'vijayawada', name: 'Vijayawada', state: 'Andhra Pradesh', lat: 16.5062, lng: 80.648, corridorHint: 'NH-16 · NH-65' },
  { id: 'hyderabad', name: 'Hyderabad', state: 'Telangana', lat: 17.385, lng: 78.4867, corridorHint: 'NH-65 · NH-44' },
  { id: 'bengaluru', name: 'Bengaluru', state: 'Karnataka', lat: 12.9716, lng: 77.5946, corridorHint: 'NH-48 · NH-44' },
  { id: 'chennai', name: 'Chennai', state: 'Tamil Nadu', lat: 13.0827, lng: 80.2707, corridorHint: 'NH-16 · NH-48' },
  { id: 'kochi', name: 'Kochi', state: 'Kerala', lat: 9.9312, lng: 76.2673, corridorHint: 'NH-66' },
  { id: 'mumbai', name: 'Mumbai', state: 'Maharashtra', lat: 19.076, lng: 72.8777, corridorHint: 'NH-48 · NH-53 · NH-66' },
  { id: 'pune', name: 'Pune', state: 'Maharashtra', lat: 18.5204, lng: 73.8567, corridorHint: 'NH-48 · NH-65' },
  { id: 'ahmedabad', name: 'Ahmedabad', state: 'Gujarat', lat: 23.0225, lng: 72.5714, corridorHint: 'NH-48 West' },
  { id: 'jaipur', name: 'Jaipur', state: 'Rajasthan', lat: 26.9124, lng: 75.7873, corridorHint: 'NH-48' },
  { id: 'delhi', name: 'Delhi', state: 'NCR', lat: 28.6139, lng: 77.209, corridorHint: 'NH-44 · NH-19 · NH-48' },
  { id: 'chandigarh', name: 'Chandigarh', state: 'UT', lat: 30.7333, lng: 76.7794, corridorHint: 'NH-44 · NH-03' },
  { id: 'lucknow', name: 'Lucknow', state: 'Uttar Pradesh', lat: 26.8467, lng: 80.9462, corridorHint: 'NH-27' },
  { id: 'nagpur', name: 'Nagpur', state: 'Maharashtra', lat: 21.1458, lng: 79.0882, corridorHint: 'NH-44 · NH-53' },
  { id: 'kolkata', name: 'Kolkata', state: 'West Bengal', lat: 22.5726, lng: 88.3639, corridorHint: 'NH-19 · NH-16 · NH-53' },
  { id: 'bhubaneswar', name: 'Bhubaneswar', state: 'Odisha', lat: 20.2961, lng: 85.8245, corridorHint: 'NH-16 East' },
  { id: 'guwahati', name: 'Guwahati', state: 'Assam', lat: 26.1445, lng: 91.7362, corridorHint: 'NH-27' },
];

export const SPONSOR_PRESETS: SponsorPreset[] = [
  {
    id: 'godavari-coffee',
    brandName: 'Godavari Roasters',
    tagline: 'Fresh highway filter coffee at NH-16 rest stops',
    color: '#f43f5e',
    category: 'Cafe Chain',
  },
  {
    id: 'deccan-ev',
    brandName: 'Deccan Charge',
    tagline: 'Fast EV charging plazas across national highways',
    color: '#e879f9',
    category: 'Mobility',
  },
  {
    id: 'spice-route',
    brandName: 'Kora Tiffins',
    tagline: 'Open 24×7 highway tiffins near toll plazas',
    color: '#22d3ee',
    category: 'Dining',
  },
  {
    id: 'sahyadri-stays',
    brandName: 'Highway Express Inn',
    tagline: 'Clean transit lounges for overnight riders',
    color: '#facc15',
    category: 'Hospitality',
  },
];

export const DATA_SOURCE_META = {
  operator_gps: {
    label: 'Operator GPS',
    shortLabel: 'GPS',
    color: '#10b981',
    bgClass: 'bg-emerald-500/12 border-emerald-400/35 text-emerald-300',
    description: 'Direct telematics feed from bus depot GPS unit.',
  },
  rider_confirmed: {
    label: 'Rider-Confirmed',
    shortLabel: 'Rider',
    color: '#3b82f6',
    bgClass: 'bg-blue-500/12 border-blue-400/35 text-blue-300',
    description: 'Live position verified by checked-in onboard riders.',
  },
  schedule_estimated: {
    label: 'Schedule-Estimated',
    shortLabel: 'Est.',
    color: '#f59e0b',
    bgClass: 'bg-amber-500/12 border-amber-400/35 text-amber-300',
    description: 'Interpolated from timetable and historical corridor pace.',
  },
} as const;
