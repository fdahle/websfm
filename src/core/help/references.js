// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The bibliography: every published method WebSfM implements or follows, written once
// and cited by key — from a glossary entry's `refs:` frontmatter (its "Sources" list),
// the About dialog's acknowledgments and the Quality Report's "Methods used". A test
// checks every cited key resolves and every entry here is cited somewhere.
//
// Add an entry when code implements a published method: the key is first author +
// year (+ a letter when one author has two that year), `authors` as they appear on the
// paper, a DOI where one exists (else `url`). Cite only what the code actually does —
// the comment at the implementation names the paper too.

/**
 * @typedef {{ authors: string[], year: number, title: string, venue: string, doi?: string, url?: string }} Reference
 * @type {Record<string, Reference>}
 */
export const REFERENCES = {
  // ── Features and matching ──
  schwarz1978: {
    authors: ['Gideon Schwarz'],
    year: 1978,
    title: 'Estimating the dimension of a model',
    venue: 'The Annals of Statistics 6(2), 461–464',
    doi: '10.1214/aos/1176344136',
  },
  lowe2004: {
    authors: ['David G. Lowe'],
    year: 2004,
    title: 'Distinctive image features from scale-invariant keypoints',
    venue: 'International Journal of Computer Vision 60(2), 91–110',
    doi: '10.1023/B:VISI.0000029664.99615.94',
  },
  malkov2020: {
    authors: ['Yu. A. Malkov', 'D. A. Yashunin'],
    year: 2020,
    title: 'Efficient and robust approximate nearest neighbor search using hierarchical navigable small world graphs',
    venue: 'IEEE Transactions on Pattern Analysis and Machine Intelligence 42(4), 824–836',
    doi: '10.1109/TPAMI.2018.2889473',
  },
  arandjelovic2012: {
    authors: ['Relja Arandjelović', 'Andrew Zisserman'],
    year: 2012,
    title: 'Three things everyone should know to improve object retrieval',
    venue: 'IEEE Conference on Computer Vision and Pattern Recognition (CVPR)',
    doi: '10.1109/CVPR.2012.6248018',
  },
  jegou2010: {
    authors: ['Hervé Jégou', 'Matthijs Douze', 'Cordelia Schmid', 'Patrick Pérez'],
    year: 2010,
    title: 'Aggregating local descriptors into a compact image representation',
    venue: 'IEEE Conference on Computer Vision and Pattern Recognition (CVPR), 3304–3311',
    doi: '10.1109/CVPR.2010.5540039',
  },
  arandjelovic2013: {
    authors: ['Relja Arandjelović', 'Andrew Zisserman'],
    year: 2013,
    title: 'All about VLAD',
    venue: 'IEEE Conference on Computer Vision and Pattern Recognition (CVPR), 1578–1585',
    doi: '10.1109/CVPR.2013.207',
  },
  detone2018: {
    authors: ['Daniel DeTone', 'Tomasz Malisiewicz', 'Andrew Rabinovich'],
    year: 2018,
    title: 'SuperPoint: self-supervised interest point detection and description',
    venue: 'CVPR Workshops',
    doi: '10.1109/CVPRW.2018.00060',
  },
  tyszkiewicz2020: {
    authors: ['Michał J. Tyszkiewicz', 'Pascal Fua', 'Eduard Trulls'],
    year: 2020,
    title: 'DISK: learning local features with policy gradient',
    venue: 'Advances in Neural Information Processing Systems (NeurIPS) 33',
    url: 'https://arxiv.org/abs/2006.13566',
  },
  zhao2023: {
    authors: ['Xiaoming Zhao', 'Xingming Wu', 'Weihai Chen', 'Peter C. Y. Chen', 'Qingsong Xu', 'Zhengguo Li'],
    year: 2023,
    title: 'ALIKED: a lighter keypoint and descriptor extraction network via deformable transformation',
    venue: 'IEEE Transactions on Instrumentation and Measurement 72',
    doi: '10.1109/TIM.2023.3271000',
  },
  lindenberger2023: {
    authors: ['Philipp Lindenberger', 'Paul-Edouard Sarlin', 'Marc Pollefeys'],
    year: 2023,
    title: 'LightGlue: local feature matching at light speed',
    venue: 'IEEE/CVF International Conference on Computer Vision (ICCV), 17581–17592',
    doi: '10.1109/ICCV51070.2023.01616',
  },
  lindenberger2026: {
    authors: ['Philipp Lindenberger', 'Paul-Edouard Sarlin', 'Ondrej Miksik', 'Marc Pollefeys'],
    year: 2026,
    title: 'FlexGlue: sparse-to-dense feature matching and visual disambiguation',
    venue: 'arXiv preprint 2610.32976',
    url: 'https://arxiv.org/abs/2610.32976',
  },
  fischler1981: {
    authors: ['Martin A. Fischler', 'Robert C. Bolles'],
    year: 1981,
    title:
      'Random sample consensus: a paradigm for model fitting with applications to image analysis and automated cartography',
    venue: 'Communications of the ACM 24(6), 381–395',
    doi: '10.1145/358669.358692',
  },
  chum2005: {
    authors: ['Ondřej Chum', 'Jiří Matas'],
    year: 2005,
    title: 'Matching with PROSAC – progressive sample consensus',
    venue: 'IEEE Conference on Computer Vision and Pattern Recognition (CVPR)',
    doi: '10.1109/CVPR.2005.221',
  },
  barath2020: {
    authors: ['Daniel Barath', 'Jana Noskova', 'Maksym Ivashechkin', 'Jiří Matas'],
    year: 2020,
    title: 'MAGSAC++, a fast, reliable and accurate robust estimator',
    venue: 'IEEE/CVF Conference on Computer Vision and Pattern Recognition (CVPR)',
    url: 'https://arxiv.org/abs/1912.05909',
  },

  // ── The match graph view ──
  brandes2007: {
    authors: ['Ulrik Brandes', 'Christian Pich'],
    year: 2007,
    title: 'Eigensolver methods for progressive multidimensional scaling of large data',
    venue: 'Graph Drawing (GD 2006), Lecture Notes in Computer Science 4372, 42–53',
    doi: '10.1007/978-3-540-70904-6_6',
  },

  // ── Two-view geometry, pose, bundle adjustment ──
  hartley1997: {
    authors: ['Richard I. Hartley'],
    year: 1997,
    title: 'In defense of the eight-point algorithm',
    venue: 'IEEE Transactions on Pattern Analysis and Machine Intelligence 19(6), 580–593',
    doi: '10.1109/34.601246',
  },
  hartley2004: {
    authors: ['Richard Hartley', 'Andrew Zisserman'],
    year: 2004,
    title: 'Multiple View Geometry in Computer Vision (2nd edition)',
    venue: 'Cambridge University Press',
    doi: '10.1017/CBO9780511811685',
  },
  nister2004: {
    authors: ['David Nistér'],
    year: 2004,
    title: 'An efficient solution to the five-point relative pose problem',
    venue: 'IEEE Transactions on Pattern Analysis and Machine Intelligence 26(6), 756–770',
    doi: '10.1109/TPAMI.2004.17',
  },
  stewenius2006: {
    authors: ['Henrik Stewénius', 'Christopher Engels', 'David Nistér'],
    year: 2006,
    title: 'Recent developments on direct relative orientation',
    venue: 'ISPRS Journal of Photogrammetry and Remote Sensing 60(4), 284–294',
    doi: '10.1016/j.isprsjprs.2006.03.005',
  },
  persson2018: {
    authors: ['Mikael Persson', 'Klas Nordberg'],
    year: 2018,
    title: 'Lambda Twist: an accurate fast robust perspective three point (P3P) solver',
    venue: 'European Conference on Computer Vision (ECCV)',
    doi: '10.1007/978-3-030-01225-0_20',
  },
  triggs2000: {
    authors: ['Bill Triggs', 'Philip F. McLauchlan', 'Richard I. Hartley', 'Andrew W. Fitzgibbon'],
    year: 2000,
    title: 'Bundle adjustment — a modern synthesis',
    venue: 'Vision Algorithms: Theory and Practice, LNCS 1883, 298–372',
    doi: '10.1007/3-540-44480-7_21',
  },
  vautherin2016: {
    authors: [
      'Jonas Vautherin',
      'Simon Rutishauser',
      'Klaus Schneider-Zapp',
      'Hon Fai Choi',
      'Venera Chovancova',
      'Alexis Glass',
      'Christoph Strecha',
    ],
    year: 2016,
    title: 'Photogrammetric accuracy and modeling of rolling shutter cameras',
    venue: 'ISPRS Annals of the Photogrammetry, Remote Sensing and Spatial Information Sciences III-3, 139–146',
    doi: '10.5194/isprs-annals-III-3-139-2016',
  },
  micasense2017: {
    authors: ['MicaSense'],
    year: 2017,
    title: 'MicaSense RedEdge and Altum image processing tutorials (imageprocessing)',
    venue: 'GitHub, MIT licence',
    url: 'https://github.com/micasense/imageprocessing',
  },
  olson2011: {
    authors: ['Edwin Olson'],
    year: 2011,
    title: 'AprilTag: A robust and flexible visual fiducial system',
    venue: 'IEEE International Conference on Robotics and Automation (ICRA), 3400–3407',
    doi: '10.1109/ICRA.2011.5979561',
  },
  wang2016: {
    authors: ['John Wang', 'Edwin Olson'],
    year: 2016,
    title: 'AprilTag 2: Efficient and robust fiducial detection',
    venue: 'IEEE/RSJ International Conference on Intelligent Robots and Systems (IROS), 4193–4198',
    doi: '10.1109/IROS.2016.7759617',
  },
  garridojurado2014: {
    authors: [
      'Sergio Garrido-Jurado',
      'Rafael Muñoz-Salinas',
      'Francisco José Madrid-Cuevas',
      'Manuel Jesús Marín-Jiménez',
    ],
    year: 2014,
    title: 'Automatic generation and detection of highly reliable fiducial markers under occlusion',
    venue: 'Pattern Recognition 47(6), 2280–2292',
    doi: '10.1016/j.patcog.2014.01.005',
  },
  agarwal2010: {
    authors: ['Sameer Agarwal', 'Noah Snavely', 'Steven M. Seitz', 'Richard Szeliski'],
    year: 2010,
    title: 'Bundle adjustment in the large',
    venue: 'European Conference on Computer Vision (ECCV)',
    doi: '10.1007/978-3-642-15552-9_3',
  },
  nash1990: {
    authors: ['Stephen G. Nash', 'Ariela Sofer'],
    year: 1990,
    title: 'Assessing a search direction within a truncated-Newton method',
    venue: 'Operations Research Letters 9(4), 219–221',
    doi: '10.1016/0167-6377(90)90065-D',
  },
  schonberger2016: {
    authors: ['Johannes L. Schönberger', 'Jan-Michael Frahm'],
    year: 2016,
    title: 'Structure-from-motion revisited',
    venue: 'IEEE Conference on Computer Vision and Pattern Recognition (CVPR)',
    doi: '10.1109/CVPR.2016.445',
  },
  brown1966: {
    authors: ['Duane C. Brown'],
    year: 1966,
    title: 'Decentering distortion of lenses',
    venue: 'Photogrammetric Engineering 32(3), 444–462',
  },
  kannala2006: {
    authors: ['Juho Kannala', 'Sami S. Brandt'],
    year: 2006,
    title: 'A generic camera model and calibration method for conventional, wide-angle, and fish-eye lenses',
    venue: 'IEEE Transactions on Pattern Analysis and Machine Intelligence 28(8), 1335–1340',
    doi: '10.1109/TPAMI.2006.153',
  },
  // Focal–height correlation of a nadir UAV block (core/sfm/focalHeight.js): over a
  // flat block the principal distance and the camera heights are strongly correlated
  // (δz = m_b·δc); cross strips at another height, or a GCP, separate them.
  benassi2017: {
    authors: [
      'Francesco Benassi',
      "Elisa Dall'Asta",
      'Fabrizio Diotri',
      'Gianfranco Forlani',
      'Morra di Cella, Umberto',
      'Riccardo Roncella',
      'Marina Santise',
    ],
    year: 2017,
    title: 'Testing accuracy and repeatability of UAV blocks oriented with GNSS-supported aerial triangulation',
    venue: 'Remote Sensing 9(2), 172',
    doi: '10.3390/rs9020172',
  },
  horn1987: {
    authors: ['Berthold K. P. Horn'],
    year: 1987,
    title: 'Closed-form solution of absolute orientation using unit quaternions',
    venue: 'Journal of the Optical Society of America A 4(4), 629–642',
    doi: '10.1364/JOSAA.4.000629',
  },

  // The a posteriori precision and the control check of a held bundle adjustment.
  baarda1968: {
    authors: ['Willem Baarda'],
    year: 1968,
    title: 'A testing procedure for use in geodetic networks',
    venue: 'Netherlands Geodetic Commission, Publications on Geodesy, New Series 2(5), Delft',
  },
  forstner1979: {
    authors: ['Wolfgang Förstner'],
    year: 1979,
    title: 'Ein Verfahren zur Schätzung von Varianz- und Kovarianzkomponenten',
    venue: 'Allgemeine Vermessungs-Nachrichten 86, 446–453',
  },
  takahashi1973: {
    authors: ['Kazuhiro Takahashi', 'John Fagan', 'Mo-Shing Chen'],
    year: 1973,
    title: 'Formation of a sparse bus impedance matrix and its application to short circuit study',
    venue: 'Proceedings of the 8th Power Industry Computer Applications Conference (PICA), 63–69',
  },
  lin2011: {
    authors: ['Lin Lin', 'Chao Yang', 'Juan C. Meza', 'Jianfeng Lu', 'Lexing Ying', 'Weinan E'],
    year: 2011,
    title: 'SelInv — an algorithm for selected inversion of a sparse symmetric matrix',
    venue: 'ACM Transactions on Mathematical Software 37(4), 40',
    doi: '10.1145/1916461.1916464',
  },
  // ── Dense reconstruction ──
  merrell2007: {
    authors: [
      'Paul Merrell',
      'Amir Akbarzadeh',
      'Liang Wang',
      'Philippos Mordohai',
      'Jan-Michael Frahm',
      'Ruigang Yang',
      'David Nistér',
      'Marc Pollefeys',
    ],
    year: 2007,
    title: 'Real-time visibility-based fusion of depth maps',
    venue: 'IEEE International Conference on Computer Vision (ICCV)',
    doi: '10.1109/ICCV.2007.4408984',
  },
  bleyer2011: {
    authors: ['Michael Bleyer', 'Christoph Rhemann', 'Carsten Rother'],
    year: 2011,
    title: 'PatchMatch stereo — stereo matching with slanted support windows',
    venue: 'British Machine Vision Conference (BMVC)',
    doi: '10.5244/C.25.14',
  },
  galliani2015: {
    authors: ['Silvano Galliani', 'Katrin Lasinger', 'Konrad Schindler'],
    year: 2015,
    title: 'Massively parallel multiview stereopsis by surface normal diffusion',
    venue: 'IEEE International Conference on Computer Vision (ICCV)',
    doi: '10.1109/ICCV.2015.106',
  },
  schonberger2016b: {
    authors: ['Johannes L. Schönberger', 'Enliang Zheng', 'Jan-Michael Frahm', 'Marc Pollefeys'],
    year: 2016,
    title: 'Pixelwise view selection for unstructured multi-view stereo',
    venue: 'European Conference on Computer Vision (ECCV)',
    doi: '10.1007/978-3-319-46487-9_31',
  },
  xu2019: {
    authors: ['Qingshan Xu', 'Wenbing Tao'],
    year: 2019,
    title: 'Multi-scale geometric consistency guided multi-view stereo',
    venue: 'IEEE/CVF Conference on Computer Vision and Pattern Recognition (CVPR), 5478–5487',
    doi: '10.1109/CVPR.2019.00563',
  },
  xu2020: {
    authors: ['Qingshan Xu', 'Wenbing Tao'],
    year: 2020,
    title: 'Planar prior assisted PatchMatch multi-view stereo',
    venue: 'AAAI Conference on Artificial Intelligence 34(07), 12516–12523',
    doi: '10.1609/aaai.v34i07.6940',
  },
  cigolle2014: {
    authors: ['Zina H. Cigolle', 'Sam Donow', 'Daniel Evangelakos', 'Michael Mara', 'Morgan McGuire', 'Quirin Meyer'],
    year: 2014,
    title: 'A survey of efficient representations for independent unit vectors',
    venue: 'Journal of Computer Graphics Techniques 3(2), 1–30',
    url: 'https://jcgt.org/published/0003/02/01/',
  },
  cuthill1969: {
    authors: ['E. Cuthill', 'J. McKee'],
    year: 1969,
    title: 'Reducing the bandwidth of sparse symmetric matrices',
    venue: 'Proceedings of the 24th National Conference of the ACM, 157–172',
    doi: '10.1145/800195.805928',
  },
  george1979: {
    authors: ['Alan George', 'Joseph W. H. Liu'],
    year: 1979,
    title: 'An implementation of a pseudoperipheral node finder',
    venue: 'ACM Transactions on Mathematical Software 5(3), 284–295',
    doi: '10.1145/355841.355845',
  },
  rusu2008: {
    authors: ['Radu Bogdan Rusu', 'Zoltan Csaba Marton', 'Nico Blodow', 'Mihai Dolha', 'Michael Beetz'],
    year: 2008,
    title: 'Towards 3D point cloud based object maps for household environments',
    venue: 'Robotics and Autonomous Systems 56(11), 927–941',
    doi: '10.1016/j.robot.2008.08.005',
  },

  // ── Meshes and texture ──
  kazhdan2013: {
    authors: ['Michael Kazhdan', 'Hugues Hoppe'],
    year: 2013,
    title: 'Screened Poisson surface reconstruction',
    venue: 'ACM Transactions on Graphics 32(3), 29',
    doi: '10.1145/2487228.2487237',
  },
  garland1997: {
    authors: ['Michael Garland', 'Paul S. Heckbert'],
    year: 1997,
    title: 'Surface simplification using quadric error metrics',
    venue: 'SIGGRAPH 97, 209–216',
    doi: '10.1145/258734.258849',
  },
  taubin1995: {
    authors: ['Gabriel Taubin'],
    year: 1995,
    title: 'A signal processing approach to fair surface design',
    venue: 'SIGGRAPH 95, 351–358',
    doi: '10.1145/218380.218473',
  },
  waechter2014: {
    authors: ['Michael Waechter', 'Nils Moehrle', 'Michael Goesele'],
    year: 2014,
    title: 'Let there be color! Large-scale texturing of 3D reconstructions',
    venue: 'European Conference on Computer Vision (ECCV)',
    doi: '10.1007/978-3-319-10602-1_54',
  },

  // ── Text on the photos ──
  liao2020: {
    authors: ['Minghui Liao', 'Zhaoyi Wan', 'Cong Yao', 'Kai Chen', 'Xiang Bai'],
    year: 2020,
    title: 'Real-time scene text detection with differentiable binarization',
    venue: 'AAAI Conference on Artificial Intelligence 34(07), 11474–11481',
    doi: '10.1609/aaai.v34i07.6812',
  },
  graves2006: {
    authors: ['Alex Graves', 'Santiago Fernández', 'Faustino Gomez', 'Jürgen Schmidhuber'],
    year: 2006,
    title: 'Connectionist temporal classification: labelling unsegmented sequence data with recurrent neural networks',
    venue: 'International Conference on Machine Learning (ICML), 369–376',
    doi: '10.1145/1143844.1143891',
  },

  // ── Orthophoto, rasters, point-cloud tools ──
  burt1983: {
    authors: ['Peter J. Burt', 'Edward H. Adelson'],
    year: 1983,
    title: 'A multiresolution spline with application to image mosaics',
    venue: 'ACM Transactions on Graphics 2(4), 217–236',
    doi: '10.1145/245.247',
  },
  brown2007: {
    authors: ['Matthew Brown', 'David G. Lowe'],
    year: 2007,
    title: 'Automatic panoramic image stitching using invariant features',
    venue: 'International Journal of Computer Vision 74(1), 59–73',
    doi: '10.1007/s11263-006-0002-3',
  },
  boykov2001: {
    authors: ['Yuri Boykov', 'Olga Veksler', 'Ramin Zabih'],
    year: 2001,
    title: 'Fast approximate energy minimization via graph cuts',
    venue: 'IEEE Transactions on Pattern Analysis and Machine Intelligence 23(11), 1222–1239',
    doi: '10.1109/34.969114',
  },
  boykov2004: {
    authors: ['Yuri Boykov', 'Vladimir Kolmogorov'],
    year: 2004,
    title: 'An experimental comparison of min-cut/max-flow algorithms for energy minimization in vision',
    venue: 'IEEE Transactions on Pattern Analysis and Machine Intelligence 26(9), 1124–1137',
    doi: '10.1109/TPAMI.2004.60',
  },
  zhang2016: {
    authors: ['Wuming Zhang', 'Jianbo Qi', 'Peng Wan', 'Hongtao Wang', 'Donghui Xie', 'Xiaoyan Wang', 'Guangjian Yan'],
    year: 2016,
    title: 'An easy-to-use airborne LiDAR data filtering method based on cloth simulation',
    venue: 'Remote Sensing 8(6), 501',
    doi: '10.3390/rs8060501',
  },
  weinmann2015: {
    authors: ['Martin Weinmann', 'Boris Jutzi', 'Stefan Hinz', 'Clément Mallet'],
    year: 2015,
    title:
      'Semantic point cloud interpretation based on optimal neighborhoods, relevant features and efficient classifiers',
    venue: 'ISPRS Journal of Photogrammetry and Remote Sensing 105, 286–304',
    doi: '10.1016/j.isprsjprs.2015.01.016',
  },
  woebbecke1995: {
    authors: ['David M. Woebbecke', 'George E. Meyer', 'Von Bargen, Kenneth', 'David A. Mortensen'],
    year: 1995,
    title: 'Color indices for weed identification under various soil, residue, and lighting conditions',
    venue: 'Transactions of the ASAE 38(1), 259–269',
    doi: '10.13031/2013.27838',
  },
  horn1981: {
    authors: ['Berthold K. P. Horn'],
    year: 1981,
    title: 'Hill shading and the reflectance map',
    venue: 'Proceedings of the IEEE 69(1), 14–47',
    doi: '10.1109/PROC.1981.11918',
  },
  mark1992: {
    authors: ['Robert K. Mark'],
    year: 1992,
    title: 'Multidirectional, oblique-weighted, shaded-relief image of the Island of Hawaii',
    venue: 'U.S. Geological Survey Open-File Report 92-422',
    url: 'https://pubs.usgs.gov/of/1992/of92-422/',
  },
  nuth2011: {
    authors: ['Christopher Nuth', 'Andreas Kääb'],
    year: 2011,
    title:
      'Co-registration and bias corrections of satellite elevation data sets for quantifying glacier thickness change',
    venue: 'The Cryosphere 5(1), 271–290',
    doi: '10.5194/tc-5-271-2011',
  },
  // Software: its docs ask for the Zenodo DOI of all versions, besides each method's
  // paper. A group author keeps its trailing comma, so it formats as one name. 2026:
  // v0.2.0, the version whose chain Co-register DEM follows.
  xdem2026: {
    authors: ['xDEM contributors,'],
    year: 2026,
    title: 'xDEM: analysis of digital elevation models for geosciences',
    venue: 'Software, Zenodo',
    doi: '10.5281/zenodo.4809697',
  },
  shepard1968: {
    authors: ['Donald Shepard'],
    year: 1968,
    title: 'A two-dimensional interpolation function for irregularly-spaced data',
    venue: 'Proceedings of the 23rd ACM National Conference, 517–524',
    doi: '10.1145/800186.810616',
  },
  besl1992: {
    authors: ['Paul J. Besl', 'Neil D. McKay'],
    year: 1992,
    title: 'A method for registration of 3-D shapes',
    venue: 'IEEE Transactions on Pattern Analysis and Machine Intelligence 14(2), 239–256',
    doi: '10.1109/34.121791',
  },
  chen1992: {
    authors: ['Yang Chen', 'Gérard Medioni'],
    year: 1992,
    title: 'Object modelling by registration of multiple range images',
    venue: 'Image and Vision Computing 10(3), 145–155',
    doi: '10.1016/0262-8856(92)90066-C',
  },
  asprs2023: {
    authors: ['ASPRS'],
    year: 2023,
    title: 'ASPRS Positional Accuracy Standards for Digital Geospatial Data, Edition 2, Version 1.0',
    venue: 'American Society for Photogrammetry and Remote Sensing',
    url: 'https://publicdocuments.asprs.org/PositionalAccuracyStd-Ed2-V1',
  },
  // ── Geodesy (measuring on the map) ──
  vincenty1975: {
    authors: ['T. Vincenty'],
    year: 1975,
    title: 'Direct and inverse solutions of geodesics on the ellipsoid with application of nested equations',
    venue: 'Survey Review 23(176), 88–93',
    doi: '10.1179/sre.1975.23.176.88',
  },
  snyder1987: {
    authors: ['John P. Snyder'],
    year: 1987,
    title: 'Map Projections — A Working Manual',
    venue: 'U.S. Geological Survey Professional Paper 1395',
    doi: '10.3133/pp1395',
  },
  // ── The atmosphere ──
  edlen1966: {
    authors: ['Bengt Edlén'],
    year: 1966,
    title: 'The refractive index of air',
    venue: 'Metrologia 2(2), 71–80',
    doi: '10.1088/0026-1394/2/2/002',
  },
}

// An author is "Given names Surname", or "Surname, Given names" when the surname has
// more than one word ("Von Bargen, Kenneth").
const splitName = (name) => {
  const comma = name.indexOf(',')
  if (comma >= 0)
    return {
      last: name.slice(0, comma).trim(),
      given: name
        .slice(comma + 1)
        .trim()
        .split(/\s+/),
    }
  const parts = name.trim().split(/\s+/)
  return { last: parts.pop(), given: parts }
}
const surname = (name) => splitName(name).last

/** "Lowe 2004", "Kazhdan & Hoppe 2013", "Bleyer et al. 2011". */
export function citeShort(key) {
  const r = REFERENCES[key]
  if (!r) return key
  const a = r.authors
  const who =
    a.length === 1 ? surname(a[0]) : a.length === 2 ? `${surname(a[0])} & ${surname(a[1])}` : `${surname(a[0])} et al.`
  return `${who} ${r.year}`
}

/** The link a reference opens: its DOI, else its URL, else null. */
export function referenceUrl(key) {
  const r = REFERENCES[key]
  if (!r) return null
  return r.doi ? `https://doi.org/${r.doi}` : (r.url ?? null)
}

/** "Lowe, D. G. (2004). Title. Venue." — a full citation as plain text, with its DOI or
 * URL appended unless `link` is false (a caller that renders the link itself). */
export function formatReference(key, { link = true } = {}) {
  const r = REFERENCES[key]
  if (!r) return key
  const initials = (name) => {
    const { last, given } = splitName(name)
    const ini = given
      .filter(Boolean)
      .map((p) =>
        p
          .split('-')
          .map((s) => `${s[0]}.`)
          .join('-'),
      )
      .join(' ')
    return ini ? `${last}, ${ini}` : last
  }
  const names = r.authors.map(initials)
  const who = names.length > 1 ? `${names.slice(0, -1).join(', ')} & ${names.at(-1)}` : names[0]
  const tail = !link ? '' : r.doi ? ` https://doi.org/${r.doi}` : r.url ? ` ${r.url}` : ''
  return `${who} (${r.year}). ${r.title}. ${r.venue}.${tail}`
}

/** Keys from a comma-separated `refs:` list, in order, de-duplicated. */
export function parseRefKeys(text) {
  return [
    ...new Set(
      String(text ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ]
}
