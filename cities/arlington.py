"""Arlington's audited source registry. Runtime and pedestrian builders load this profile.

Native building/height/roof data remain in the retained snapshot; no Mapillary
acquisition or derived photo analysis is part of this profile.
"""
from cities import Archive,Grid,Layer,Profile,Streetscape,Town,Terrain

PROFILE=Profile(
    name="arlington",title="Arlington",
    grid=Grid(crs="EPSG:2249",unit="US survey foot",origin=(746000,2977000)),
    terrain=Terrain(project="MA_CentralEastern_2021_B21",acquired=("2021-03-20","2021-04-24"),
        raster={"path":"arlington/pipeline/sources/terrain-georef.bsq",
            "sha256":"9637522533d707048f0893fc52b28a15f31ab92141cf90f3da06d674cf9baed7",
            "bbox":[735800,2969400,756100,2984800],"cols":1025,"rows":1025,
            "crs":"EPSG:2249","vertical_unit":"metre","pixel_reference":"center","adjustAspectRatio":False},
        grid={"west":-10200,"north":7800,"step":25,"cols":813,"rows":617},pit_ft=-20),
    aerial=Layer(name="COQ2025INDEX_POLY",download="https://s3.dualstack.us-east-1.amazonaws.com/download.massgis.digital.mass.gov/images/coq2025_jp2/COQ2025INDEX_POLY.zip",
        sha256="4fbc61e34b24b7785a2715be54e33d98eb3cc7a2612214a63aa84bebfa7c6a59",crs="EPSG:26986",date="2025-03-18 / 2025-04-23",
        metadata="https://www.mass.gov/info-details/massgis-data-2025-aerial-imagery",title="MassGIS 2025 RGB-IR leaf-off orthophotography"),
    historic=Layer(name="MHCINV_PT",download="https://s3.us-east-1.amazonaws.com/download.massgis.digital.mass.gov/shapefiles/state/MHC_Inventory_SHP.zip",
        sha256="e858031c97d21b23deddea5c6239e153f3b50ed4d5f43c7f486d445035bd235d",crs="EPSG:26986",date="2026-06-04",
        metadata="https://www.mass.gov/info-details/massgis-data-mhc-historic-inventory",title="MassGIS MHC Historic Inventory, June 2026"),
    town=Town(
        town_id=10,snapshot="arlington-2026-12-28",out="data/arlington",page="arlington/atlas.html",
        parcel_archive=Archive(url='https://s3.us-east-1.amazonaws.com/download.massgis.digital.mass.gov/shapefiles/l3parcels/L3_SHP_M010_ARLINGTON.zip',sha256='d87d7231fcb037eaa703a137505187e2ec31fe2ca95a145d0e38598161d1211f',path="arlington/pipeline/sources/parcels.zip",retrieved='2026-12-28T20:58:49.941653+00:00',modified="",title="MassGIS Arlington parcels"),
        parcels=Layer(name='L3_SHP_M010_Arlington/M010TaxPar_CY26_FY26',sha256='4ab214f5fdf972d1678a9c70b5f264274eee3270276fa6459c481f868070e0f3',crs="EPSG:26986",rows=12643,download='https://s3.us-east-1.amazonaws.com/download.massgis.digital.mass.gov/shapefiles/l3parcels/L3_SHP_M010_ARLINGTON.zip'),
        structure_archive=Archive(url='https://s3.us-east-1.amazonaws.com/download.massgis.digital.mass.gov/shapefiles/structures/structures_poly_10.zip',sha256='0b39c39e6ddd6c2df293bf9d25c69433fbf69f9d20faf67b1696bf9e18278994',path="arlington/pipeline/sources/structures.zip",retrieved='2026-12-28T20:58:48.937485+00:00',modified="",title="MassGIS Arlington structures"),
        structures=Layer(name='structures_poly_10',sha256='0c17135de0ef7bbe2a3cdbc56122db5d44713a93d155cf5e3c717d47d3c553e1',crs="EPSG:26986",rows=15186,download='https://s3.us-east-1.amazonaws.com/download.massgis.digital.mass.gov/shapefiles/structures/structures_poly_10.zip'),
        boundary_archive=Archive(url='https://s3.us-east-1.amazonaws.com/download.massgis.digital.mass.gov/shapefiles/state/townssurvey_shp.zip',sha256='fa28c827471a88698ec0bfc7ce11b6957cfbf93f4e1e15c980e8d04410a9537d',path="arlington/pipeline/sources/boundary.zip",retrieved='2026-12-28T20:58:52.039338+00:00',modified="",title="MassGIS Arlington boundary"),
        boundary=Layer(name='TOWNSSURVEY_POLYM',sha256='2277c95307fd418cc4cd2bcf6030132b4ec44b635ab0dff9b89f9152188d6d8f',crs="EPSG:26986",rows=351,download='https://s3.us-east-1.amazonaws.com/download.massgis.digital.mass.gov/shapefiles/state/townssurvey_shp.zip'),
        assessor=Layer(name="L3_SHP_M010_Arlington/M010Assess_CY26_FY26",sha256="26b782e42bbfceb8ca3091a6b15c208971fa74fe0bcd04c66ddb259ed1c634f0",crs="none",rows=15663),
        use_codes=Layer(name="L3_SHP_M010_Arlington/M010UC_LUT_CY26_FY26",sha256="f935b3b6606ac2114874355376a3ccd15c93f437ab7cd971f26c4b57aaca35d4",crs="none",rows=610),
        fiscal_year=2026,town_rows=15186,
        hosted="https://services1.arcgis.com/hGdibHYSPO59RG1h/ArcGIS/rest/services/Building_Structures/FeatureServer/0",
        parcel_credit="MassGIS and Town of Arlington Assessors",structure_credit="MassGIS and Town of Arlington GIS",boundary_credit="MassGIS",
    ),
    streetscape=Streetscape(
        snapshot="arlington/pipeline/public/data/atlas.json.gz",out="data/arlington/environment",cache="street-source-audit",
        sources={
            "school-directory":Layer(name="SCHOOLS_PT",sha256="17d2bf2b6a756b6ba5eb56d1a2a387c8732a78c359ce8e804256e75c459a9b45",crs="EPSG:26986",date="2026-11-09",
                download="https://s3.us-east-1.amazonaws.com/download.massgis.digital.mass.gov/shapefiles/state/schools.zip",
                metadata="https://www.mass.gov/info-details/massgis-data-massachusetts-schools-pre-k-through-high-school",title="MassGIS / DESE pre-K-12 school locations"),
            "osm-details":Layer(name="OSM street details",sha256='f02be2a5ef7df2d73f032d5372f43ad222780560dca1c866b93f3a4e5068e463',crs="EPSG:4326",date="2026-12-29",download="https://overpass-api.de/api/interpreter"),
            "town-roads":Layer(name="Arlington_Roads",sha256="cbe56949d55590ca2d872a4ef2d7ebd3adda11f1da37e1ada9c76221d47191e5",crs="EPSG:2249",download="https://services2.arcgis.com/s1Sh73K7qtP9JdrG/arcgis/rest/services/Arlington_Roads/FeatureServer/0"),
            "town-poles":Layer(name="Arlington_Street_Poles",sha256="3254900a45027cd2819d12fdb29690e8762cf672dda00355607c5317260e32de",crs="EPSG:2249",download="https://services2.arcgis.com/s1Sh73K7qtP9JdrG/arcgis/rest/services/Arlington_Street_Poles/FeatureServer/0"),
            "town-trees":Layer(name="Public Shade Trees",sha256="5bc5a21917bd8203e0ee2bd2eabb49809bdc144d09dc369027322e65b0c3bb21",rows=10927,title="Normalized retained planted/nonremoved tree snapshot",crs="EPSG:2249",download="https://services2.arcgis.com/s1Sh73K7qtP9JdrG/arcgis/rest/services/Public_Shade_Trees/FeatureServer/0"),
            "town-structure-mask":Layer(name="Arlington_Structures_(view)",sha256="36aa120df7258af922f90fb1b7fdc543ecb0b24bc7bd2d644dc4bb96ae68ee0e",rows=18500,crs="EPSG:2249",title="Retained active Town structure outlines; paving exclusion only",
                download="https://services2.arcgis.com/s1Sh73K7qtP9JdrG/arcgis/rest/services/Arlington_Structures_(view)/FeatureServer/4"),
        },
    ),
)
