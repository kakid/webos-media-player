/**
 * Sample library for the GitHub Pages demo: the Blender open movies, streamed
 * from Wikimedia Commons. They are licensed CC BY / CC BY-SA, so they can be
 * played, framed and credited publicly, which commercial titles could not.
 */

import type { TechFlags } from '../types';

const COMMONS = 'https://upload.wikimedia.org/wikipedia/commons';

/** A file on Commons: `dir` is its hashed upload folder, `file` its name. */
export interface CommonsMedia {
  dir: string;
  file: string;
  /** Which rendition to stream. Originals run to several GB, so prefer a transcode. */
  stream: '480p' | '240p' | 'original';
  durationSec: number;
  sizeBytes: number;
  /** Resolution of the original upload, shown as the file's badge. */
  resolution: TechFlags['resolution'];
  /** Second to grab a frame from for backdrops and episode stills. */
  frameAt: number;
  license: string;
}

export type PosterMotif = 'sun' | 'peaks' | 'rings' | 'waves' | 'orbit' | 'stripes' | 'grid';

export interface PosterStyle {
  /** Top, bottom and accent colours. */
  palette: [string, string, string];
  motif: PosterMotif;
}

export interface DemoMovie {
  slug: string;
  title: string;
  year: number;
  releaseDate?: string;
  genres: string[];
  rating: number;
  tagline?: string;
  overview: string;
  directors: string[];
  cast: Array<{ name: string; role?: string }>;
  collection?: { id: number; name: string };
  poster: PosterStyle;
  /** Release-style file names, so the details screen has something real to show. */
  files: Array<{ fileName: string; media: CommonsMedia; codec: string }>;
}

export interface DemoEpisode {
  number: number;
  title: string;
  airDate: string;
  overview: string;
  fileName: string;
  media: CommonsMedia;
}

export interface DemoSeries {
  slug: string;
  title: string;
  year: number;
  genres: string[];
  rating: number;
  overview: string;
  creators: string[];
  status: string;
  poster: PosterStyle;
  backdrop: CommonsMedia;
  seasons: Array<{ number: number; airDate: string; episodes: DemoEpisode[] }>;
}

/** Files nothing could be matched to; they land in the Videos tab. */
export interface DemoLooseFile {
  slug: string;
  fileName: string;
  guessedTitle: string;
  guessedYear?: number;
  media: CommonsMedia;
}

export function streamUrl(media: CommonsMedia): string {
  if (media.stream === 'original') return `${COMMONS}/${media.dir}/${media.file}`;
  return `${COMMONS}/transcoded/${media.dir}/${media.file}/${media.file}.${media.stream}.vp9.webm`;
}

/** Commons renders a still of any video frame on request. */
export function frameUrl(media: CommonsMedia, width: 330 | 500 | 960 | 1280, at = media.frameAt): string {
  return `${COMMONS}/thumb/${media.dir}/${media.file}/${width}px-seek=${at}-${media.file}.jpg`;
}

const CLASSICS = { id: 1, name: 'Open Movie Classics' };
const SHORTS = { id: 2, name: 'Blender Studio Shorts' };

export const DEMO_MOVIES: DemoMovie[] = [
  {
    slug: 'elephants-dream',
    title: 'Elephants Dream',
    year: 2006,
    releaseDate: '2006-03-24',
    genres: ['Animation', 'Science Fiction'],
    rating: 6.1,
    tagline: 'The first open movie.',
    overview:
      'Old Proog guides young Emo through an endless, ever-shifting machine world, but the two of them see very different things in it.',
    directors: ['Bassam Kurdali'],
    cast: [
      { name: 'Tygo Gernandt', role: 'Proog' },
      { name: 'Cas Jansen', role: 'Emo' },
    ],
    collection: CLASSICS,
    poster: { palette: ['#2b3440', '#0b0d10', '#d98b3a'], motif: 'grid' },
    files: [
      {
        fileName: 'Elephants.Dream.2006.1080p.WEB.VP9.Opus.webm',
        codec: 'VP9',
        media: {
          dir: 'a/a2',
          file: 'Elephants_Dream_(2006).webm',
          stream: '480p',
          durationSec: 658,
          sizeBytes: 840_078_359,
          resolution: '1080p',
          frameAt: 395,
          license: 'CC BY 2.5',
        },
      },
    ],
  },
  {
    slug: 'big-buck-bunny',
    title: 'Big Buck Bunny',
    year: 2008,
    releaseDate: '2008-05-30',
    genres: ['Animation', 'Comedy', 'Family'],
    rating: 6.5,
    tagline: 'Payback is a gentle giant.',
    overview:
      "A big, good-natured rabbit just wants a quiet day in the meadow. Three bullying rodents have other plans, and he finally decides they've gone too far.",
    directors: ['Sacha Goedegebure'],
    cast: [],
    collection: CLASSICS,
    poster: { palette: ['#7cc4e8', '#2f6b2a', '#ffe27a'], motif: 'sun' },
    files: [
      {
        fileName: 'Big.Buck.Bunny.2008.2160p.WEB.VP9.Opus.webm',
        codec: 'VP9',
        media: {
          dir: 'c/c0',
          file: 'Big_Buck_Bunny_4K.webm',
          stream: '480p',
          durationSec: 635,
          sizeBytes: 2_964_839_055,
          resolution: '2160p',
          frameAt: 254,
          license: 'CC BY 3.0',
        },
      },
    ],
  },
  {
    slug: 'sintel',
    title: 'Sintel',
    year: 2010,
    releaseDate: '2010-09-30',
    genres: ['Animation', 'Fantasy', 'Adventure'],
    rating: 7.0,
    tagline: 'She would find her dragon, whatever it took.',
    overview:
      'A lone young woman crosses frozen mountains and strange cities in search of Scales, the baby dragon she rescued and raised, after it is carried off.',
    directors: ['Colin Levy'],
    cast: [
      { name: 'Halina Reijn', role: 'Sintel' },
      { name: 'Thom Hoffman', role: 'Shaman' },
    ],
    collection: CLASSICS,
    poster: { palette: ['#36506b', '#0d1520', '#e0f0ff'], motif: 'peaks' },
    files: [
      {
        fileName: 'Sintel.2010.4K.WEB.VP9.Opus.webm',
        codec: 'VP9',
        media: {
          dir: 'f/f1',
          file: 'Sintel_movie_4K.webm',
          stream: '480p',
          durationSec: 888,
          sizeBytes: 3_498_222_237,
          resolution: '2160p',
          frameAt: 533,
          license: 'CC BY 3.0',
        },
      },
    ],
  },
  {
    slug: 'tears-of-steel',
    title: 'Tears of Steel',
    year: 2012,
    releaseDate: '2012-09-26',
    genres: ['Science Fiction', 'Action'],
    rating: 6.0,
    tagline: 'Saving the world, one break-up at a time.',
    overview:
      'In a future Amsterdam overrun by robots, a band of scientists and warriors tries to rewrite history by staging the memory of one bad break-up.',
    directors: ['Ian Hubert'],
    cast: [
      { name: 'Derek de Lint' },
      { name: 'Sergio Hasselbaink' },
      { name: 'Rogier Schippers' },
      { name: 'Vanja Rukavina' },
    ],
    collection: CLASSICS,
    poster: { palette: ['#4a5560', '#121518', '#6fd3ff'], motif: 'stripes' },
    // Two copies of the same film: the details screen offers a version picker.
    files: [
      {
        fileName: 'Tears.of.Steel.2012.2160p.WEB.VP9.Opus.webm',
        codec: 'VP9',
        media: {
          dir: '1/10',
          file: 'Tears_of_Steel_in_4k_-_Official_Blender_Foundation_release.webm',
          stream: '480p',
          durationSec: 734,
          sizeBytes: 958_806_974,
          resolution: '2160p',
          frameAt: 294,
          license: 'CC BY 3.0',
        },
      },
      {
        fileName: 'Tears.of.Steel.2012.1080p.WEB.VP9.Opus.webm',
        codec: 'VP9',
        media: {
          dir: 'c/cb',
          file: 'Tears_of_Steel_1080p.webm',
          stream: '480p',
          durationSec: 734,
          sizeBytes: 571_346_576,
          resolution: '1080p',
          frameAt: 294,
          license: 'CC BY 3.0',
        },
      },
    ],
  },
  {
    slug: 'cosmos-laundromat',
    title: 'Cosmos Laundromat: First Cycle',
    year: 2015,
    releaseDate: '2015-08-10',
    genres: ['Animation', 'Comedy', 'Fantasy'],
    rating: 6.9,
    overview:
      'On a desolate island, Franck, a sheep who has had enough, meets a smooth-talking salesman who offers him the gift of a lifetime. Several of them, in fact.',
    directors: ['Mathieu Auvray'],
    cast: [],
    poster: { palette: ['#3b3f6e', '#120f22', '#ff8a5c'], motif: 'orbit' },
    files: [
      {
        fileName: 'Cosmos.Laundromat.First.Cycle.2015.1080p.WEB.VP9.Opus.webm',
        codec: 'VP9',
        media: {
          dir: '3/36',
          file: 'Cosmos_Laundromat_-_First_Cycle_-_Official_Blender_Foundation_release.webm',
          stream: '480p',
          durationSec: 731,
          sizeBytes: 594_685_641,
          resolution: '1080p',
          frameAt: 292,
          license: 'CC BY-SA 3.0',
        },
      },
    ],
  },
  {
    slug: 'glass-half',
    title: 'Glass Half',
    year: 2015,
    genres: ['Animation', 'Comedy'],
    rating: 6.4,
    overview:
      'Two visitors in an art gallery cannot agree on a single painting. A short comedy about taste, drawn with real-time cartoon rendering.',
    directors: ['Beorn Leonard'],
    cast: [],
    collection: SHORTS,
    poster: { palette: ['#f2c14e', '#d1495b', '#1d1d1d'], motif: 'rings' },
    files: [
      {
        fileName: 'Glass.Half.2015.2160p.WEB.VP9.Opus.webm',
        codec: 'VP9',
        media: {
          dir: '0/02',
          file: 'Glass_Half_-_Blender_Open_Movie-full_movie.webm',
          stream: '480p',
          durationSec: 193,
          sizeBytes: 175_136_749,
          resolution: '2160p',
          frameAt: 39,
          license: 'CC BY 4.0',
        },
      },
    ],
  },
  {
    slug: 'monkaa',
    title: 'Monkaa',
    year: 2014,
    genres: ['Animation', 'Family'],
    rating: 6.2,
    overview: 'A small blue monkey with a lot of bounce goes exploring across a bright, strange planet.',
    directors: [],
    cast: [],
    poster: { palette: ['#3fc1c9', '#1b5e4a', '#ff6fa3'], motif: 'waves' },
    files: [
      {
        fileName: 'Monkaa.2014.1080p.WEB.VP9.Opus.webm',
        codec: 'VP9',
        media: {
          dir: 'b/b8',
          file: 'Monkaa.webm',
          stream: '480p',
          durationSec: 362,
          sizeBytes: 139_836_117,
          resolution: '1080p',
          frameAt: 72,
          license: 'CC BY-SA 3.0',
        },
      },
    ],
  },
  {
    slug: 'the-daily-dweebs',
    title: 'The Daily Dweebs',
    year: 2017,
    genres: ['Animation', 'Comedy', 'Family'],
    rating: 6.3,
    overview: 'Sixty seconds of slapstick starring one very excitable little dog.',
    directors: [],
    cast: [],
    collection: SHORTS,
    poster: { palette: ['#ffb26b', '#b5523b', '#fff3d6'], motif: 'sun' },
    files: [
      {
        fileName: 'The.Daily.Dweebs.2017.2160p.WEB.VP9.Opus.webm',
        codec: 'VP9',
        media: {
          dir: 'b/b2',
          file: 'The_Daily_Dweebs_-_Blender_Open_Movie-full_movie.webm',
          stream: '480p',
          durationSec: 60,
          sizeBytes: 147_627_996,
          resolution: '2160p',
          frameAt: 24,
          license: 'CC BY 4.0',
        },
      },
    ],
  },
  {
    slug: 'hero',
    title: 'Hero',
    year: 2018,
    genres: ['Animation', 'Action'],
    rating: 6.3,
    overview:
      "A hand-drawn action short that showed off Blender's Grease Pencil, drawing 2D animation straight into a 3D scene.",
    directors: ['Daniel Martínez Lara'],
    cast: [],
    collection: SHORTS,
    poster: { palette: ['#f7e3c2', '#e0763b', '#2a2a40'], motif: 'stripes' },
    files: [
      {
        fileName: 'Hero.2018.1080p.WEB.VP9.Opus.webm',
        codec: 'VP9',
        media: {
          dir: 'a/a9',
          file: 'HERO_-_Blender_Open_Movie-full_movie.webm',
          stream: 'original',
          durationSec: 237,
          sizeBytes: 60_475_168,
          resolution: '1080p',
          frameAt: 142,
          license: 'CC BY 4.0',
        },
      },
    ],
  },
  {
    slug: 'spring',
    title: 'Spring',
    year: 2019,
    releaseDate: '2019-04-04',
    genres: ['Animation', 'Fantasy'],
    rating: 7.3,
    tagline: 'Every winter ends.',
    overview:
      'A shepherd girl and her dog face the ancient spirits of the mountain to keep the cycle of life turning.',
    directors: ['Andy Goralczyk'],
    cast: [],
    collection: SHORTS,
    poster: { palette: ['#1f4e5f', '#0a1a1f', '#9fe3c8'], motif: 'sun' },
    files: [
      {
        fileName: 'Spring.2019.1080p.WEB.VP9.Opus.webm',
        codec: 'VP9',
        media: {
          dir: 'a/a5',
          file: 'Spring_-_Blender_Open_Movie.webm',
          stream: '480p',
          durationSec: 464,
          sizeBytes: 81_781_205,
          resolution: '1080p',
          frameAt: 278,
          license: 'CC BY 4.0',
        },
      },
    ],
  },
  {
    slug: 'coffee-run',
    title: 'Coffee Run',
    year: 2020,
    releaseDate: '2020-05-29',
    genres: ['Animation', 'Drama'],
    rating: 6.8,
    overview: 'Fuelled by caffeine, a young woman races through the bittersweet memories of a relationship that ended.',
    directors: ['Hjalti Hjálmarsson'],
    cast: [],
    collection: SHORTS,
    poster: { palette: ['#9b7bea', '#2c1b4d', '#7ef0d0'], motif: 'grid' },
    files: [
      {
        fileName: 'Coffee.Run.2020.1080p.WEB.VP9.Opus.webm',
        codec: 'VP9',
        media: {
          dir: '3/3f',
          file: 'Coffee_Run_-_Blender_Open_Movie-full_movie.webm',
          stream: '480p',
          durationSec: 185,
          sizeBytes: 29_260_881,
          resolution: '1080p',
          frameAt: 37,
          license: 'CC BY 4.0',
        },
      },
    ],
  },
  {
    slug: 'sprite-fright',
    title: 'Sprite Fright',
    year: 2021,
    releaseDate: '2021-10-29',
    genres: ['Animation', 'Comedy', 'Horror'],
    rating: 7.1,
    tagline: 'Leave no trace. Or else.',
    overview:
      'A group of rowdy teenagers on a woodland outing discover the forest belongs to tiny mushroom sprites, who do not take kindly to litter.',
    directors: ['Matthew Luhn'],
    cast: [],
    collection: SHORTS,
    poster: { palette: ['#5a7d3a', '#1a2410', '#ff5d5d'], motif: 'rings' },
    files: [
      {
        fileName: 'Sprite.Fright.2021.1080p.WEB.VP9.Opus.webm',
        codec: 'VP9',
        media: {
          dir: '7/76',
          file: 'Sprite_Fright_-_Blender_Open_Movie-full_movie.webm',
          stream: '480p',
          durationSec: 630,
          sizeBytes: 158_621_642,
          resolution: '1080p',
          frameAt: 126,
          license: 'CC BY 4.0',
        },
      },
    ],
  },
  {
    slug: 'charge',
    title: 'Charge',
    year: 2022,
    releaseDate: '2022-12-15',
    genres: ['Animation', 'Science Fiction', 'Action'],
    rating: 6.9,
    overview:
      'In an energy-starved future, a desperate old man breaks into a battery factory and comes face to face with its security robot.',
    directors: [],
    cast: [],
    collection: SHORTS,
    poster: { palette: ['#3d2a22', '#0f0a08', '#ffb347'], motif: 'stripes' },
    files: [
      {
        fileName: 'Charge.2022.2160p.WEB.VP9.Opus.webm',
        codec: 'VP9',
        media: {
          dir: '7/7a',
          file: 'Charge_-_Blender_Open_Movie-full_movie.webm',
          stream: '480p',
          durationSec: 263,
          sizeBytes: 223_478_979,
          resolution: '2160p',
          frameAt: 53,
          license: 'CC BY 4.0',
        },
      },
    ],
  },
  {
    slug: 'wing-it',
    title: 'Wing It!',
    year: 2023,
    releaseDate: '2023-09-12',
    genres: ['Animation', 'Comedy', 'Family'],
    rating: 7.0,
    overview: 'A cat and a dog build a home-made rocket. Confidence is the only part of it that is finished.',
    directors: [],
    cast: [],
    collection: SHORTS,
    poster: { palette: ['#2e4a9e', '#111a3a', '#ff7a2f'], motif: 'waves' },
    files: [
      {
        fileName: 'Wing.It.2023.1080p.WEB.VP9.Opus.webm',
        codec: 'VP9',
        media: {
          dir: '3/38',
          file: 'WING_IT!_-_Blender_Open_Movie-full_movie.webm',
          stream: '480p',
          durationSec: 238,
          sizeBytes: 36_196_718,
          resolution: '1080p',
          frameAt: 95,
          license: 'CC BY 4.0',
        },
      },
    ],
  },
];

export const DEMO_SERIES: DemoSeries[] = [
  {
    slug: 'caminandes',
    title: 'Caminandes',
    year: 2013,
    genres: ['Animation', 'Comedy', 'Family'],
    rating: 7.2,
    overview:
      'Koro the llama lives in Patagonia and is certain the grass is greener somewhere he is not allowed to go. Fences, roads and one pesky penguin stand in his way.',
    creators: ['Pablo Vazquez'],
    status: 'Ended',
    poster: { palette: ['#f2b880', '#8a5a3b', '#fff4e0'], motif: 'peaks' },
    backdrop: {
      dir: 'd/d0',
      file: 'Caminandes-_Llama_Drama_-_Short_Movie.ogv',
      stream: '480p',
      durationSec: 90,
      sizeBytes: 31_428_271,
      resolution: '1080p',
      frameAt: 18,
      license: 'CC BY 3.0',
    },
    seasons: [
      {
        number: 1,
        airDate: '2013-11-16',
        episodes: [
          {
            number: 1,
            title: 'Llama Drama',
            airDate: '2013-11-16',
            overview: 'Koro wants to get to the other side of the road. The road has opinions about that.',
            fileName: 'Caminandes.S01E01.Llama.Drama.1080p.WEB.webm',
            media: {
              dir: 'd/d0',
              file: 'Caminandes-_Llama_Drama_-_Short_Movie.ogv',
              stream: '480p',
              durationSec: 90,
              sizeBytes: 31_428_271,
              resolution: '1080p',
              frameAt: 18,
              license: 'CC BY 3.0',
            },
          },
          {
            number: 2,
            title: 'Gran Dillama',
            airDate: '2013-11-22',
            overview:
              'The juiciest grass in Patagonia grows just past an electric fence. Koro has a plan. Several, actually.',
            fileName: 'Caminandes.S01E02.Gran.Dillama.1080p.WEB.webm',
            media: {
              dir: '7/7c',
              file: "Caminandes_-_Gran_Dillama_-_Blender_Foundation's_new_Open_Movie.webm",
              stream: '480p',
              durationSec: 146,
              sizeBytes: 43_033_601,
              resolution: '1080p',
              frameAt: 29,
              license: 'CC BY-SA 3.0',
            },
          },
          {
            number: 3,
            title: 'Llamigos',
            airDate: '2016-01-29',
            overview:
              'Winter has come, food is scarce, and Koro meets Oti the penguin in an epic fight over the last berry.',
            fileName: 'Caminandes.S01E03.Llamigos.1080p.WEB.webm',
            media: {
              dir: 'a/ab',
              file: 'Caminandes_3_-_Llamigos_-_Blender_Animated_Short.webm',
              stream: '480p',
              durationSec: 150,
              sizeBytes: 59_968_030,
              resolution: '1080p',
              frameAt: 30,
              license: 'CC BY 3.0',
            },
          },
        ],
      },
    ],
  },
];

export const DEMO_LOOSE_FILES: DemoLooseFile[] = [
  {
    slug: 'sintel-trailer',
    fileName: 'sintel_trailer-1080p.ogv',
    guessedTitle: 'sintel trailer',
    guessedYear: 2010,
    media: {
      dir: '0/06',
      file: 'Sintel_trailer-1080p.ogv',
      stream: '480p',
      durationSec: 52,
      sizeBytes: 44_448_221,
      resolution: '1080p',
      frameAt: 20,
      license: 'CC BY 3.0',
    },
  },
  {
    slug: 'big-buck-bunny-trailer',
    fileName: 'big_buck_bunny_trailer_400p.ogv',
    guessedTitle: 'big buck bunny trailer',
    guessedYear: 2008,
    media: {
      dir: 'b/b3',
      file: 'Big_Buck_Bunny_Trailer_400p.ogv',
      stream: '240p',
      durationSec: 33,
      sizeBytes: 4_360_399,
      resolution: '480p',
      frameAt: 15,
      license: 'CC BY 3.0',
    },
  },
];
