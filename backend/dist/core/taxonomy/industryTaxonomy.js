"use strict";
/**
 * Industry/vertical taxonomy for classifying websites and documents.
 * Shared by both site classifier and document classifier.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.INDUSTRY_RULES = void 0;
exports.classifyIndustry = classifyIndustry;
exports.INDUSTRY_RULES = {
    automotive: {
        keywords: [
            'car', 'cars', 'vehicle', 'vehicles', 'automobile', 'automotive', 'truck', 'trucks',
            'motorcycle', 'bike', 'bikes', 'scooter', 'bus', 'cycle', 'vin', 'oem', 'dealer',
            'dealership', 'parts', 'fitment', 'mileage', 'horsepower', 'engine', 'transmission',
            'sedan', 'suv', 'hatchback', 'coupe', 'convertible', 'mpg', 'fuel', 'tyre', 'tire',
            'brakes', 'exhaust', 'chassis', 'torque', 'rpm', 'auto parts', 'car accessories',
        ],
        urlPatterns: ['/vehicles', '/cars', '/auto', '/dealer', '/inventory', '/fleet', '/parts'],
        schemaHints: ['vehicle', 'car', 'motorizedvehicle', 'autodealership'],
        domPatterns: ['[class*="vehicle"]', '[class*="car-"]', '[data-vehicle]', '[data-vin]'],
        tldHints: [],
    },
    food: {
        keywords: [
            'food', 'recipe', 'recipes', 'menu', 'restaurant', 'ingredients', 'nutrition',
            'calories', 'grocery', 'groceries', 'dairy', 'milk', 'yogurt', 'curd', 'cheese',
            'chocolate', 'ice cream', 'bakery', 'organic', 'vegan', 'gluten-free', 'meal',
            'cooking', 'cuisine', 'delivery', 'takeout', 'dine', 'dining', 'snack', 'beverage',
            'drink', 'coffee', 'tea', 'juice', 'protein', 'carbs', 'fat', 'fiber', 'vitamin',
        ],
        urlPatterns: ['/menu', '/recipe', '/food', '/restaurant', '/grocery', '/meals', '/nutrition'],
        schemaHints: ['recipe', 'restaurant', 'menu', 'foodestablishment', 'nutritioninformation'],
        domPatterns: ['[class*="recipe"]', '[class*="menu-item"]', '[class*="nutrition"]', '[itemprop="recipeIngredient"]'],
        tldHints: [],
    },
    healthcare: {
        keywords: [
            'health', 'healthcare', 'medical', 'medicine', 'doctor', 'clinic', 'hospital',
            'patient', 'treatment', 'diagnosis', 'symptoms', 'dosage', 'pharmacy', 'drug',
            'prescription', 'tablet', 'capsule', 'vaccine', 'therapy', 'surgeon', 'dentist',
            'wellness', 'supplement', 'vitamin', 'lab', 'blood test', 'x-ray', 'mri',
            'physiotherapy', 'ayurvedic', 'homeopathic', 'medicare', 'insurance claim',
        ],
        urlPatterns: ['/health', '/medical', '/doctor', '/clinic', '/pharmacy', '/treatment', '/patient'],
        schemaHints: ['medicalcondition', 'drug', 'physician', 'hospital', 'medicalclinic', 'pharmacy'],
        domPatterns: ['[class*="doctor"]', '[class*="clinic"]', '[class*="medical"]', '[class*="health"]'],
        tldHints: ['.health', '.med'],
    },
    jewelry: {
        keywords: [
            'jewelry', 'jewellery', 'gold', 'silver', 'diamond', 'platinum', 'gemstone',
            'carat', 'karat', 'ring', 'necklace', 'bracelet', 'earring', 'pendant',
            'engagement ring', 'wedding band', 'solitaire', 'cubic zirconia', 'pearl',
            'ruby', 'sapphire', 'emerald', 'hallmark', 'purity', 'jeweler', 'ornament',
        ],
        urlPatterns: ['/jewelry', '/jewellery', '/gold', '/diamond', '/rings', '/necklaces'],
        schemaHints: ['product'], // jewelry sites are mostly product sites
        domPatterns: ['[class*="jewel"]', '[class*="carat"]', '[class*="ring"]'],
        tldHints: [],
    },
    government: {
        keywords: [
            'government', 'department', 'ministry', 'bureau', 'agency', 'permit', 'license',
            'ordinance', 'public notice', 'gazette', 'regulation', 'legislation', 'statute',
            'municipal', 'federal', 'state government', 'council', 'commission', 'authority',
            'tax', 'filing', 'compliance', 'civic', 'citizen', 'voter', 'election',
            'parliamentary', 'senate', 'congress', 'governor', 'mayor',
        ],
        urlPatterns: ['/department', '/services', '/permits', '/regulations', '/notices'],
        schemaHints: ['governmentorganization', 'governmentservice', 'governmentoffice'],
        domPatterns: ['[class*="gov-"]', '[class*="department"]', '[class*="agency"]'],
        tldHints: ['.gov', '.gov.in', '.gov.uk', '.gov.au', '.mil'],
    },
    education: {
        keywords: [
            'education', 'school', 'university', 'college', 'course', 'courses', 'student',
            'faculty', 'professor', 'curriculum', 'syllabus', 'enrollment', 'degree',
            'diploma', 'certificate', 'exam', 'quiz', 'assignment', 'lecture', 'tutorial',
            'admission', 'scholarship', 'campus', 'academic', 'semester', 'gpa',
        ],
        urlPatterns: ['/courses', '/admissions', '/faculty', '/campus', '/academics', '/students'],
        schemaHints: ['educationalorganization', 'course', 'school'],
        domPatterns: ['[class*="course"]', '[class*="faculty"]', '[class*="campus"]'],
        tldHints: ['.edu', '.ac.uk', '.ac.in', '.edu.au'],
    },
    finance: {
        keywords: [
            'finance', 'bank', 'banking', 'loan', 'mortgage', 'investment', 'stock',
            'mutual fund', 'insurance', 'credit', 'debit', 'interest rate', 'emi',
            'portfolio', 'trading', 'forex', 'cryptocurrency', 'bitcoin', 'blockchain',
            'fintech', 'payment', 'wallet', 'upi', 'neft', 'swift', 'account',
        ],
        urlPatterns: ['/banking', '/loans', '/investments', '/insurance', '/trading', '/accounts'],
        schemaHints: ['financialproduct', 'bankaccount', 'loanorcredit', 'investmentfund'],
        domPatterns: ['[class*="bank"]', '[class*="loan"]', '[class*="finance"]', '[class*="invest"]'],
        tldHints: ['.bank', '.finance'],
    },
    real_estate: {
        keywords: [
            'real estate', 'property', 'properties', 'apartment', 'house', 'villa', 'condo',
            'rent', 'lease', 'mortgage', 'sqft', 'sq ft', 'square feet', 'bedroom', 'bhk',
            'plot', 'land', 'commercial', 'residential', 'broker', 'agent', 'listing',
            'open house', 'foreclosure', 'townhouse', 'penthouse', 'flat',
        ],
        urlPatterns: ['/properties', '/listings', '/homes', '/apartments', '/rent', '/sale'],
        schemaHints: ['realestagelisting', 'residence', 'apartment', 'house'],
        domPatterns: ['[class*="property"]', '[class*="listing"]', '[class*="real-estate"]', '[class*="sqft"]'],
        tldHints: [],
    },
    travel: {
        keywords: [
            'travel', 'hotel', 'flight', 'booking', 'reservation', 'destination', 'tourism',
            'resort', 'vacation', 'holiday', 'cruise', 'itinerary', 'check-in', 'check-out',
            'hostel', 'airbnb', 'motel', 'lodge', 'safari', 'tour', 'guide', 'backpacking',
            'visa', 'passport', 'airport', 'airline', 'railway', 'train', 'bus ticket',
        ],
        urlPatterns: ['/hotels', '/flights', '/booking', '/destinations', '/tours', '/travel'],
        schemaHints: ['hotel', 'lodgingbusiness', 'touristattraction', 'flight', 'travelaction'],
        domPatterns: ['[class*="hotel"]', '[class*="flight"]', '[class*="booking"]', '[class*="travel"]'],
        tldHints: ['.travel'],
    },
    beauty: {
        keywords: [
            'beauty', 'cosmetic', 'cosmetics', 'skincare', 'skin care', 'makeup', 'lipstick',
            'foundation', 'sunscreen', 'moisturizer', 'lotion', 'cream', 'serum', 'shampoo',
            'conditioner', 'hair care', 'nail polish', 'fragrance', 'perfume', 'deodorant',
            'toothpaste', 'toothbrush', 'personal care', 'grooming', 'salon', 'spa',
            'facial', 'exfoliate', 'cleanser', 'toner', 'mascara', 'eyeliner',
        ],
        urlPatterns: ['/beauty', '/skincare', '/makeup', '/cosmetics', '/personal-care'],
        schemaHints: ['product'],
        domPatterns: ['[class*="beauty"]', '[class*="skincare"]', '[class*="cosmetic"]'],
        tldHints: [],
    },
    electronics: {
        keywords: [
            'electronics', 'electronic', 'gadget', 'gadgets', 'laptop', 'computer', 'phone',
            'smartphone', 'tablet', 'monitor', 'keyboard', 'mouse', 'headphone', 'speaker',
            'camera', 'printer', 'router', 'modem', 'wifi', 'bluetooth', 'usb', 'hdmi',
            'gaming', 'console', 'gpu', 'cpu', 'ram', 'ssd', 'hdd', 'led', 'lcd', 'oled',
            'watt', 'voltage', 'charger', 'battery', 'power bank', 'smart home', 'iot',
            'bulb', 'light', 'lighting', 'appliance', 'washing machine', 'refrigerator',
            'microwave', 'mixer', 'grinder', 'blender', 'vacuum', 'iron', 'fan', 'ac',
        ],
        urlPatterns: ['/electronics', '/gadgets', '/computers', '/phones', '/appliances'],
        schemaHints: ['product'],
        domPatterns: ['[class*="electronic"]', '[class*="gadget"]', '[class*="tech"]'],
        tldHints: [],
    },
    fashion: {
        keywords: [
            'fashion', 'clothing', 'clothes', 'apparel', 'wear', 'dress', 'shirt', 'pants',
            'jeans', 'jacket', 'coat', 'sweater', 'hoodie', 'skirt', 'blouse', 'suit',
            't-shirt', 'trouser', 'shorts', 'legging', 'underwear', 'lingerie', 'sock',
            'shoe', 'shoes', 'sneaker', 'boot', 'sandal', 'heel', 'handbag', 'purse',
            'wallet', 'belt', 'watch', 'sunglasses', 'scarf', 'hat', 'cap', 'size s',
            'size m', 'size l', 'size xl', 'cotton', 'polyester', 'silk', 'denim', 'linen',
        ],
        urlPatterns: ['/clothing', '/fashion', '/apparel', '/wear', '/shoes', '/accessories'],
        schemaHints: ['product', 'clothingstore'],
        domPatterns: ['[class*="fashion"]', '[class*="apparel"]', '[class*="clothing"]', '[class*="size-"]'],
        tldHints: [],
    },
    furniture: {
        keywords: [
            'furniture', 'sofa', 'couch', 'table', 'chair', 'desk', 'bed', 'mattress',
            'wardrobe', 'cabinet', 'shelf', 'bookshelf', 'drawer', 'nightstand', 'ottoman',
            'recliner', 'stool', 'bench', 'dining table', 'coffee table', 'curtain',
            'curtains', 'bedsheet', 'pillow', 'cushion', 'rug', 'carpet', 'decor',
            'home decor', 'interior', 'lamp', 'mirror', 'vase', 'storage box',
            'cup', 'mug', 'plate', 'bowl', 'kitchenware', 'cookware',
        ],
        urlPatterns: ['/furniture', '/home-decor', '/living', '/bedroom', '/kitchen', '/dining'],
        schemaHints: ['product', 'furniturestore'],
        domPatterns: ['[class*="furniture"]', '[class*="decor"]', '[class*="home-"]'],
        tldHints: [],
    },
    sports: {
        keywords: [
            'sports', 'sport', 'fitness', 'gym', 'exercise', 'workout', 'yoga', 'running',
            'cricket', 'football', 'soccer', 'basketball', 'tennis', 'badminton', 'golf',
            'swimming', 'cycling', 'marathon', 'athletic', 'athlete', 'jersey', 'equipment',
            'bat', 'ball', 'racket', 'gloves', 'helmet', 'protein powder', 'supplement',
        ],
        urlPatterns: ['/sports', '/fitness', '/gym', '/exercise', '/outdoor'],
        schemaHints: ['sportsorganization', 'sportsevent', 'exerciseplan'],
        domPatterns: ['[class*="sport"]', '[class*="fitness"]', '[class*="gym"]'],
        tldHints: [],
    },
    industrial: {
        keywords: [
            'industrial', 'manufacturing', 'factory', 'machinery', 'machine', 'tool', 'tools',
            'sewing machine', 'cnc', 'lathe', 'drill', 'welding', 'forklift', 'conveyor',
            'pump', 'compressor', 'generator', 'boiler', 'valve', 'pipe', 'fitting',
            'bearing', 'motor', 'actuator', 'plc', 'automation', 'safety equipment',
            'ppe', 'hardhat', 'goggles', 'work gloves',
        ],
        urlPatterns: ['/industrial', '/machinery', '/tools', '/equipment', '/manufacturing'],
        schemaHints: ['product'],
        domPatterns: ['[class*="industrial"]', '[class*="machine"]', '[class*="tool"]'],
        tldHints: [],
    },
    general: {
        keywords: [],
        urlPatterns: [],
        schemaHints: [],
        domPatterns: [],
        tldHints: [],
    },
};
/**
 * Classify industry from text content, URL, and optional schema types.
 */
function classifyIndustry(text, url, schemaTypes) {
    const lowerText = text.toLowerCase();
    const lowerUrl = url.toLowerCase();
    const scores = new Map();
    const industries = Object.keys(exports.INDUSTRY_RULES);
    for (const industry of industries) {
        if (industry === 'general')
            continue;
        const rule = exports.INDUSTRY_RULES[industry];
        let score = 0;
        const signals = [];
        // Keyword matches (weighted by count)
        let kwMatches = 0;
        for (const kw of rule.keywords) {
            // Use word boundary for single words, substring for phrases
            const re = kw.includes(' ')
                ? new RegExp(kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
                : new RegExp(`\\b${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
            const matches = lowerText.match(re);
            if (matches)
                kwMatches += matches.length;
        }
        if (kwMatches >= 5) {
            score += 4;
            signals.push(`keywords(${kwMatches})`);
        }
        else if (kwMatches >= 2) {
            score += 2;
            signals.push(`keywords(${kwMatches})`);
        }
        else if (kwMatches === 1) {
            score += 1;
            signals.push(`keywords(${kwMatches})`);
        }
        // URL pattern matches
        for (const pat of rule.urlPatterns) {
            if (lowerUrl.includes(pat)) {
                score += 2;
                signals.push(`url:${pat}`);
                break; // one URL match is enough
            }
        }
        // TLD hints
        for (const tld of rule.tldHints) {
            if (lowerUrl.includes(tld)) {
                score += 3;
                signals.push(`tld:${tld}`);
                break;
            }
        }
        // Schema type matches
        if (schemaTypes) {
            for (const hint of rule.schemaHints) {
                if (schemaTypes.has(hint)) {
                    score += 2;
                    signals.push(`schema:${hint}`);
                }
            }
        }
        if (score > 0) {
            scores.set(industry, { score, signals });
        }
    }
    // Find the best and second-best
    let bestType = 'general';
    let bestScore = 0;
    let bestSignals = [];
    let secondBest = 0;
    for (const [industry, { score, signals }] of scores) {
        if (score > bestScore) {
            secondBest = bestScore;
            bestScore = score;
            bestType = industry;
            bestSignals = signals;
        }
        else if (score > secondBest) {
            secondBest = score;
        }
    }
    // Confidence: gap-based (how much better is best vs second)
    let confidence = 0;
    if (bestScore > 0) {
        const gap = bestScore - secondBest;
        confidence = Math.min(Math.round((gap / bestScore + 0.3) * 50), 100) / 100;
        confidence = Math.max(confidence, 0.15); // minimum if we matched at all
    }
    return {
        industryType: bestType,
        confidence: Math.round(confidence * 100) / 100,
        signals: bestSignals,
    };
}
