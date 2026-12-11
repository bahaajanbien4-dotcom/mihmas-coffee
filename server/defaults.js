// Factory settings. Contact numbers, CR/VAT, hours and "pause orders" can be changed in Admin → Settings
// (saved in the database, they override these). Menu options (sizes, milk, extras) are edited here.
module.exports = {
  brand: { en: 'Mihmas Coffee Roasters', ar: 'محماس للقهوة المختصة' },
  unifiedNumber: '+966 53 228 8967',
  email: 'hello@example.sa',
  instagram: '',                              // e.g. 'mihmas.coffee'
  cr: '',                                     // Commercial Registration number
  vat: '',                                    // VAT registration number (15 digits)
  vatRate: 15,                                // %, prices on the menu already include VAT
  prepMinutes: 10,                            // shown to customers for "as soon as possible"
  maxOrderSar: 2000,
  // Opening hours per branch: [open, close] in 24h time. A close time earlier than the open time means after midnight.
  // Days: sun mon tue wed thu fri sat. Missing days use "all".
  branches: [
    { id: 'ruh', city: { en: 'Riyadh', ar: 'الرياض' }, name: { en: 'Al Malqa', ar: 'الملقا' },
      addr: { en: 'Anas Ibn Malik Road, Al Malqa, Riyadh', ar: 'طريق أنس بن مالك، حي الملقا، الرياض' },
      phone: '+966 53 228 8967', whatsapp: '966532288967', maps: 'https://maps.google.com/?q=Al+Malqa+Riyadh',
      hours: { all: ['06:00', '01:00'], fri: ['13:00', '01:00'] }, seats: 60, paused: false },
    { id: 'jed', city: { en: 'Jeddah', ar: 'جدة' }, name: { en: 'Al Shati', ar: 'الشاطئ' },
      addr: { en: 'Corniche Road, Al Shati, Jeddah', ar: 'طريق الكورنيش، حي الشاطئ، جدة' },
      phone: '+966 53 228 8967', whatsapp: '966532288967', maps: 'https://maps.google.com/?q=Al+Shati+Jeddah',
      hours: { all: ['07:00', '02:00'], fri: ['13:00', '02:00'] }, seats: 45, paused: false },
    { id: 'khb', city: { en: 'Khobar', ar: 'الخبر' }, name: { en: 'Al Ulaya', ar: 'العليا' },
      addr: { en: 'Prince Turki Street, Al Ulaya, Khobar', ar: 'شارع الأمير تركي، حي العليا، الخبر' },
      phone: '+966 53 228 8967', whatsapp: '966532288967', maps: 'https://maps.google.com/?q=Al+Ulaya+Khobar',
      hours: { all: ['06:30', '00:30'], fri: ['13:00', '00:30'] }, seats: 40, paused: false }
  ],
  // Drink options. add = extra price in halalas (100 = SAR 1). kcal/caf multiply the item's base values.
  options: {
    sizes: [
      { id: 's', en: 'Small · 8 oz', ar: 'صغير · 8 أونصة', add: 0, kcal: 1, caf: 1 },
      { id: 'm', en: 'Medium · 12 oz', ar: 'وسط · 12 أونصة', add: 300, kcal: 1.4, caf: 1 },
      { id: 'l', en: 'Large · 16 oz', ar: 'كبير · 16 أونصة', add: 600, kcal: 1.8, caf: 1.5 }
    ],
    milk: [
      { id: 'full', en: 'Full-cream milk', ar: 'حليب كامل الدسم', add: 0 },
      { id: 'skim', en: 'Skimmed milk', ar: 'حليب خالي الدسم', add: 0 },
      { id: 'lf', en: 'Lactose-free milk', ar: 'حليب خالٍ من اللاكتوز', add: 200 },
      { id: 'oat', en: 'Oat milk', ar: 'حليب الشوفان', add: 400 },
      { id: 'almond', en: 'Almond milk', ar: 'حليب اللوز', add: 400 }
    ],
    extras: [
      { id: 'shot', en: 'Extra espresso shot', ar: 'شوت إسبريسو إضافي', add: 400, kcal: 2, caf: 63 },
      { id: 'vanilla', en: 'Vanilla syrup', ar: 'شراب الفانيلا', add: 300, kcal: 20, caf: 0 },
      { id: 'caramel', en: 'Caramel syrup', ar: 'شراب الكراميل', add: 300, kcal: 20, caf: 0 },
      { id: 'hazelnut', en: 'Hazelnut syrup', ar: 'شراب البندق', add: 300, kcal: 20, caf: 0 },
      { id: 'saffron', en: 'Saffron', ar: 'زعفران', add: 500, kcal: 0, caf: 0 }
    ]
  },
  categories: [
    { id: 'espresso', en: 'Espresso bar', ar: 'المشروبات بالإسبريسو' },
    { id: 'brew', en: 'Filter & slow bar', ar: 'القهوة المقطرة' },
    { id: 'cold', en: 'Cold drinks', ar: 'المشروبات الباردة' },
    { id: 'saudi', en: 'Saudi coffee', ar: 'القهوة السعودية' },
    { id: 'tea', en: 'Tea & more', ar: 'الشاي وغيره' },
    { id: 'bakery', en: 'Bakery & sweets', ar: 'المخبوزات والحلى' },
    { id: 'beans', en: 'Coffee beans', ar: 'حبوب القهوة' }
  ]
};
