export const mockEvents = [
  {
    id: 'lagos-tech-summit-2027',
    title: 'Lagos Tech Summit 2027',
    city: 'Lagos',
    venue: 'Eko Convention Centre',
    date: '2027-03-18',
    status: 'published',
    description: 'Big ideas, bold builders and the people shaping what comes next.',
    tiers: [
      { id: 'lagos-early-bird', name: 'Early bird', priceCents: 250000, capacity: 100, sold: 76, available: 24 },
      { id: 'lagos-general', name: 'General admission', priceCents: 400000, capacity: 300, sold: 124, available: 176 },
      { id: 'lagos-vip', name: 'VIP access', priceCents: 1500000, capacity: 20, sold: 20, available: 0 },
    ],
  },
  {
    id: 'abuja-after-dark',
    title: 'Abuja After Dark: Live Jazz',
    city: 'Abuja',
    venue: 'The Courtyard, Wuse 2',
    date: '2027-02-28',
    status: 'published',
    description: 'A candlelit evening of live jazz, good food and easy company.',
    tiers: [
      { id: 'abuja-standard', name: 'Standard', priceCents: 180000, capacity: 160, sold: 81, available: 79 },
      { id: 'abuja-front-row', name: 'Front row', priceCents: 350000, capacity: 40, sold: 36, available: 4 },
    ],
  },
  {
    id: 'ibadan-food-festival',
    title: 'Ibadan Food & Culture Festival',
    city: 'Ibadan',
    venue: 'Agodi Gardens',
    date: '2027-04-12',
    status: 'published',
    description: 'Come hungry for local favourites, new flavours and live performances.',
    tiers: [
      { id: 'ibadan-general', name: 'General admission', priceCents: 75000, capacity: 500, sold: 500, available: 0 },
      { id: 'ibadan-family', name: 'Family pass', priceCents: 250000, capacity: 80, sold: 37, available: 43 },
    ],
  },
  {
    id: 'ph-design-week',
    title: 'Port Harcourt Design Week',
    city: 'Port Harcourt',
    venue: 'Civic Centre',
    date: '2027-03-27',
    status: 'published',
    description: 'Meet the independent designers and creative studios changing the scene.',
    tiers: [
      { id: 'ph-day-pass', name: 'Day pass', priceCents: 125000, capacity: 220, sold: 94, available: 126 },
      { id: 'ph-all-access', name: 'All access', priceCents: 500000, capacity: 55, sold: 23, available: 32 },
    ],
  },
];

export const mockBookings = [];
