import { CATALOGUE_SLOTS, instanceStart } from 'contracts';

/**
 * The fixture schedule of the demo catalogue (T67, D146). 16 leagues with 18 fictional clubs each:
 * a club belongs to one league and to one slot, so the clubs of a league are the only ones in its
 * fixtures and a club plays once every `FIXTURE_CYCLE_MS` (3 days), at the kickoff of its slot.
 * Slot `n` (0-based) belongs to league `n mod 16` and takes the pair `floor(n / 16)` of that league;
 * home and away swap every cycle. The names are made up (a city or town of the country and a club
 * form that fits it); nothing here is a real club.
 */
export interface League {
  readonly name: string;
  /** Absent for CONMEBOL: the flag shows a globe. */
  readonly countryCode?: string;
  /** The 18 clubs; slot pairs are (0,1), (2,3), ... */
  readonly teams: readonly string[];
}

const club = (forms: readonly string[], cities: readonly string[]): string[] =>
  cities.map((city, index) => (forms[index % forms.length] ?? '{}').replace('{}', city));

const SOUTH_AMERICA = [
  'Rosario Norte',
  'Montevideo Sur',
  'Valparaíso',
  'Cochabamba',
  'Asunción',
  'Guayaquil',
  'Arequipa',
  'Mendoza',
  'Belo Vale',
  'Maracay',
  'Cuenca Alta',
  'Salta',
  'Porto Sol',
  'Tucumán',
  'La Paz Alta',
  'Concepción',
  'Barranquilla Mar',
  'Quito Andino',
] as const;

export const LEAGUES: readonly League[] = [
  {
    name: 'Liga BetPlay DIMAYOR',
    countryCode: 'CO',
    teams: club(
      ['Deportivo {}', 'Atlético {}', 'Real {}', '{} FC', 'Club {}', 'Independiente {}'],
      [
        'Medellín Norte',
        'Cali Valle',
        'Bogotá Capital',
        'Barranquilla',
        'Bucaramanga',
        'Cartagena',
        'Manizales',
        'Pereira',
        'Ibagué',
        'Pasto',
        'Cúcuta',
        'Santa Marta',
        'Armenia',
        'Popayán',
        'Tunja',
        'Villavicencio',
        'Neiva',
        'Montería',
      ],
    ),
  },
  {
    name: 'Copa Colombia',
    countryCode: 'CO',
    teams: club(
      [
        'Leones de {}',
        'Halcones de {}',
        'Cóndores de {}',
        'Tigres de {}',
        'Águilas de {}',
        'Jaguares de {}',
      ],
      [
        'Antioquia',
        'Boyacá',
        'Caldas',
        'Cauca',
        'Huila',
        'Sucre',
        'Córdoba',
        'Nariño',
        'Quindío',
        'Risaralda',
        'Tolima',
        'Meta',
        'Chocó',
        'Guajira',
        'Casanare',
        'Cesar',
        'Putumayo',
        'Santander Sur',
      ],
    ),
  },
  {
    name: 'CONMEBOL Libertadores',
    teams: club(['Club {}', 'Deportivo {}', 'Atlético {}'], SOUTH_AMERICA),
  },
  {
    name: 'CONMEBOL Sudamericana',
    teams: club(['Racing {}', 'Unión {}', 'Sporting {}'], [...SOUTH_AMERICA].reverse()),
  },
  {
    name: 'Premier League',
    countryCode: 'GB',
    teams: club(
      ['{} United', '{} Town', '{} City', '{} Rovers', '{} Athletic', '{} Wanderers'],
      [
        'Ashford',
        'Brightwell',
        'Carlow',
        'Dunmore',
        'Eastleigh',
        'Fairholm',
        'Grantham',
        'Harlow',
        'Ingleby',
        'Kingsmere',
        'Lydbury',
        'Marlow',
        'Northwick',
        'Oakham',
        'Penrose',
        'Redcliffe',
        'Stanmere',
        'Thornbury',
      ],
    ),
  },
  {
    name: 'LaLiga',
    countryCode: 'ES',
    teams: club(
      ['Real {}', 'Atlético {}', 'Deportivo {}', 'CD {}', 'Racing {}', 'Sporting {}'],
      [
        'Alcázar',
        'Bética Nueva',
        'Calatayud',
        'Denia',
        'Elche Alto',
        'Figueras',
        'Guadix',
        'Huelva Mar',
        'Irún',
        'Jaén Sur',
        'Lorca',
        'Mérida',
        'Navarra Alta',
        'Osuna',
        'Ponferrada',
        'Requena',
        'Segovia',
        'Talavera',
      ],
    ),
  },
  {
    name: 'Serie A',
    countryCode: 'IT',
    teams: club(
      ['AC {}', 'US {}', 'Unione {}', 'SSC {}', 'FC {}', 'Calcio {}'],
      [
        'Alba Lunga',
        'Bellagio',
        'Cremona Nova',
        'Domodossola',
        'Empoli Alta',
        'Foggia Mare',
        'Gubbio',
        'Imola',
        'Lecce Sud',
        'Mantova',
        'Novara Est',
        'Orvieto',
        'Parma Vecchia',
        'Rimini Costa',
        'Savona',
        'Terni Alta',
        'Udine Nord',
        'Varese',
      ],
    ),
  },
  {
    name: 'Bundesliga',
    countryCode: 'DE',
    teams: club(
      ['FC {}', 'SV {}', 'TSV {}', 'VfB {}', 'SC {}', 'Eintracht {}'],
      [
        'Ahlen',
        'Bocholt',
        'Celle',
        'Dessau',
        'Erfurt Nord',
        'Flensburg',
        'Gießen',
        'Hameln',
        'Ingolstadt Süd',
        'Jena Ost',
        'Kassel',
        'Lübeck',
        'Minden',
        'Neuss',
        'Offenburg',
        'Paderborn Nord',
        'Rostock',
        'Siegen',
      ],
    ),
  },
  {
    name: 'Ligue 1',
    countryCode: 'FR',
    teams: club(
      ['AS {}', 'FC {}', 'Olympique de {}', 'Stade {}', 'RC {}', 'US {}'],
      [
        'Albi',
        'Bayonne',
        'Cannes Est',
        'Dijon Sud',
        'Épinal',
        'Fréjus',
        'Grasse',
        'Hyères',
        'Istres',
        'Laval',
        'Montauban',
        'Nîmes Nord',
        'Orange',
        'Perpignan',
        'Quimper',
        'Rodez',
        'Sète',
        'Troyes',
      ],
    ),
  },
  {
    name: 'Eredivisie',
    countryCode: 'NL',
    teams: club(
      ['FC {}', 'SC {}', 'Vitesse {}', 'AFC {}', 'RKC {}', '{} Boys'],
      [
        'Almere',
        'Breda Zuid',
        'Cuijk',
        'Delfzijl',
        'Ede',
        'Franeker',
        'Gouda',
        'Hoorn',
        'IJmuiden',
        'Kampen',
        'Leiden Oost',
        'Maastricht Noord',
        'Nijkerk',
        'Oss',
        'Purmerend',
        'Roermond',
        'Schiedam',
        'Tiel',
      ],
    ),
  },
  {
    name: 'Primeira Liga',
    countryCode: 'PT',
    teams: club(
      ['SC {}', 'CD {}', 'GD {}', 'Académica de {}', 'FC {}', 'Sporting de {}'],
      [
        'Aveiro Norte',
        'Braga Alta',
        'Chaves',
        'Douro Vale',
        'Évora',
        'Faro Mar',
        'Guarda',
        'Horta',
        'Leiria',
        'Madeira Sul',
        'Nazaré',
        'Olhão',
        'Portimão',
        'Queluz',
        'Setúbal Nova',
        'Tavira',
        'Viseu',
        'Vila Real',
      ],
    ),
  },
  {
    name: 'Liga MX',
    countryCode: 'MX',
    teams: club(
      ['Club {}', 'Deportivo {}', 'Atlético {}', 'Tigres de {}', 'Halcones de {}', 'Mineros de {}'],
      [
        'Aguascalientes Sur',
        'Campeche',
        'Durango',
        'Ensenada',
        'Guadalajara Este',
        'Hermosillo',
        'Irapuato',
        'Juárez Norte',
        'Morelia Alta',
        'Oaxaca',
        'Puebla Vieja',
        'Querétaro',
        'Saltillo',
        'Tampico',
        'Toluca Nueva',
        'Veracruz Mar',
        'Xalapa',
        'Zacatecas',
      ],
    ),
  },
  {
    name: 'Brasileirão Série A',
    countryCode: 'BR',
    teams: club(
      ['{} EC', 'Clube {}', 'Esporte Clube {}', 'Associação {}', 'Sport {}', '{} FC'],
      [
        'Aracaju Sul',
        'Blumenau',
        'Campinas Nova',
        'Divinópolis',
        'Fortaleza Norte',
        'Goiânia Alta',
        'Ilhéus',
        'Joinville Leste',
        'Londrina',
        'Maceió Mar',
        'Natal Praia',
        'Olinda',
        'Pelotas',
        'Ribeirão Vale',
        'Santos Baía',
        'Teresina',
        'Uberaba',
        'Vitória Alta',
      ],
    ),
  },
  {
    name: 'Liga Profesional Argentina',
    countryCode: 'AR',
    teams: club(
      [
        'Club Atlético {}',
        'Deportivo {}',
        'Club {}',
        'Defensores de {}',
        'Estudiantes de {}',
        'Unión de {}',
      ],
      [
        'Bahía Blanca Sur',
        'Córdoba Norte',
        'Chaco Alto',
        'Formosa',
        'Jujuy',
        'La Rioja',
        'Mar del Plata Este',
        'Neuquén',
        'Paraná',
        'Posadas',
        'Río Cuarto',
        'San Juan Alto',
        'San Luis',
        'Santa Fe Nueva',
        'Santiago del Estero',
        'Trelew',
        'Ushuaia',
        'Zárate',
      ],
    ),
  },
  {
    name: 'MLS',
    countryCode: 'US',
    teams: club(
      ['{} FC', '{} SC', '{} United', 'Real {}', '{} Rapids', '{} Union'],
      [
        'Austin Hills',
        'Boise',
        'Cascadia',
        'Dayton',
        'Eugene Bay',
        'Fresno',
        'Greenville',
        'Honolulu Reef',
        'Irvine',
        'Jacksonville Port',
        'Knoxville',
        'Louisville',
        'Memphis Delta',
        'Nashville Creek',
        'Omaha',
        'Portland Pines',
        'Raleigh',
        'Tulsa',
      ],
    ),
  },
  {
    name: 'Primera División de Uruguay',
    countryCode: 'UY',
    teams: club(
      ['Club {}', 'Atlético {}', 'Deportivo {}', 'Rampla de {}', 'Liverpool de {}', 'Central {}'],
      [
        'Artigas',
        'Canelones',
        'Colonia',
        'Durazno',
        'Florida',
        'Maldonado',
        'Melo',
        'Mercedes',
        'Minas',
        'Paysandú',
        'Punta del Este',
        'Rivera',
        'Rocha',
        'Salto',
        'San José',
        'Tacuarembó',
        'Treinta y Tres',
        'Young',
      ],
    ),
  },
];

/** The 144 catalogue slots are 16 leagues of 9 pairs. */
export const LEAGUE_COUNT = LEAGUES.length;
export const PAIRS_PER_LEAGUE = CATALOGUE_SLOTS / LEAGUE_COUNT;

export interface Fixture {
  readonly league: League;
  readonly homeTeam: string;
  readonly awayTeam: string;
  readonly kickoff: Date;
}

/** The fixture a catalogue slot plays in cycle `instance`: its kickoff, and who hosts. */
export function fixtureOf(matchId: string, slot: number, instance: number): Fixture {
  const league = LEAGUES[slot % LEAGUE_COUNT] ?? LEAGUES[0];
  const pair = Math.floor(slot / LEAGUE_COUNT);
  const first = league?.teams[2 * pair] ?? '';
  const second = league?.teams[2 * pair + 1] ?? '';
  const isSwapped = Math.abs(instance) % 2 === 1;
  return {
    league: league ?? (LEAGUES[0] as League),
    homeTeam: isSwapped ? second : first,
    awayTeam: isSwapped ? first : second,
    kickoff: instanceStart(matchId, instance),
  };
}
