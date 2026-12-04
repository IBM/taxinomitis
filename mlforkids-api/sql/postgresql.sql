SELECT pg_catalog.set_config('search_path', '', false);

CREATE SCHEMA mlforkidsdb;

CREATE TABLE mlforkidsdb.bluemixclassifiers (
    id character varying(36) NOT NULL PRIMARY KEY,
    credentialsid character varying(36) NOT NULL,
    userid character varying(36) NOT NULL,
    projectid character varying(36) NOT NULL,
    classid character varying(36) NOT NULL,
    servicetype character varying(8) NOT NULL,
    classifierid character varying(52) NOT NULL,
    url character varying(200) NOT NULL,
    name character varying(100),
    language character varying(5),
    created timestamp with time zone NOT NULL,
    expiry timestamp with time zone NOT NULL
);

CREATE TABLE mlforkidsdb.bluemixcredentials (
    id character varying(36) NOT NULL PRIMARY KEY,
    classid character varying(36) NOT NULL,
    servicetype character varying(8) NOT NULL,
    url character varying(200) NOT NULL,
    username character varying(36),
    password character varying(36),
    credstypeid smallint NOT NULL,
    notes character varying(50)
);

CREATE TABLE mlforkidsdb.bluemixcredentialspool (
    id character varying(36) NOT NULL PRIMARY KEY,
    servicetype character varying(8) NOT NULL,
    url character varying(200) NOT NULL,
    username character varying(36),
    password character varying(36),
    credstypeid smallint DEFAULT '0'::smallint NOT NULL,
    notes character varying(50) NOT NULL,
    lastfail timestamp with time zone NOT NULL,
    poolid smallint DEFAULT 0 NOT NULL
);
-- update (2 Nov 2026)
-- ALTER TABLE bluemixcredentialspool ADD COLUMN poolid smallint DEFAULT 0 NOT NULL;

CREATE TABLE mlforkidsdb.imagetraining (
    id character(36) NOT NULL PRIMARY KEY,
    projectid character varying(36) NOT NULL,
    imageurl character varying(1024) NOT NULL,
    label character varying(100),
    isstored boolean DEFAULT false
);

-- update (21 Jan 2024)
-- DROP TABLE knownsyserrors;
-- DROP TABLE notificationoptouts;

CREATE TABLE mlforkidsdb.numbersprojectsfields (
    id character(36) NOT NULL PRIMARY KEY,
    userid character varying(36) NOT NULL,
    classid character varying(36) NOT NULL,
    projectid character varying(36) NOT NULL,
    name character varying(12) NOT NULL,
    fieldtype smallint NOT NULL,
    choices character varying(125)
);
-- update (27 Dec 2022)
-- ALTER TABLE numbersprojectsfields ALTER COLUMN choices TYPE character varying(125);

CREATE TABLE mlforkidsdb.numbertraining (
    id character(36) NOT NULL PRIMARY KEY,
    projectid character varying(36) NOT NULL,
    numberdata character varying(1024) NOT NULL,
    label character varying(100)
);

CREATE TABLE mlforkidsdb.pendingjobs (
    id character(36) NOT NULL PRIMARY KEY,
    jobtype smallint NOT NULL,
    jobdata character varying(512) NOT NULL,
    attempts smallint DEFAULT '0'::smallint NOT NULL,
    lastattempt timestamp with time zone
);

CREATE TABLE mlforkidsdb.projects (
    id character varying(36) NOT NULL PRIMARY KEY,
    userid character varying(36) NOT NULL,
    classid character varying(36) NOT NULL,
    typeid smallint NOT NULL,
    name character varying(36) NOT NULL,
    language character varying(6),
    labels character varying(500) NOT NULL,
    numfields smallint NOT NULL,
    iscrowdsourced boolean DEFAULT false,

    fields character varying(500)
);

-- update (8 Jan 2024) - new table
CREATE TABLE mlforkidsdb.localprojects (
    id character varying(36) NOT NULL PRIMARY KEY,
    userid character varying(36) NOT NULL,
    classid character varying(36) NOT NULL,
    typeid smallint NOT NULL,
    name character varying(36) NOT NULL,
    labels character varying(500) NOT NULL,
    expiry timestamp with time zone NOT NULL
);

CREATE TABLE mlforkidsdb.scratchkeys (
    id character(72) NOT NULL PRIMARY KEY,
    projectname character varying(36) NOT NULL,
    projecttype character varying(8) NOT NULL,
    serviceurl character varying(200),
    serviceusername character varying(36),
    servicepassword character varying(36),
    classifierid character varying(52),
    projectid character varying(36) NOT NULL,
    userid character varying(36) NOT NULL,
    classid character varying(36) NOT NULL,
    updated timestamp with time zone
);

CREATE TABLE mlforkidsdb.sessionusers (
    id character varying(36) NOT NULL PRIMARY KEY,
    token character varying(36) NOT NULL,
    sessionexpiry timestamp with time zone
);

CREATE TABLE mlforkidsdb.sitealerts (
    "timestamp" timestamp with time zone NOT NULL PRIMARY KEY,
    severityid smallint NOT NULL,
    audienceid smallint NOT NULL,
    message character varying(280) NOT NULL,
    url character varying(280) NOT NULL,
    expiry timestamp with time zone NOT NULL
);

CREATE TABLE mlforkidsdb.soundtraining (
    id character(36) NOT NULL PRIMARY KEY,
    projectid character varying(36) NOT NULL,
    label character varying(100),
    audiourl character varying(185)
);

-- CREATE TABLE mlforkidsdb.taxinoclassifiers (
--     projectid character varying(36) NOT NULL PRIMARY KEY,
--     userid character varying(36) NOT NULL,
--     classid character varying(36) NOT NULL,
--     created timestamp with time zone NOT NULL,
--     status smallint NOT NULL
-- );
-- update (2 Apr 2024) - deleted table

CREATE TABLE mlforkidsdb.taxinoclassifiers (
    projectid character varying(36) NOT NULL PRIMARY KEY,
    userid character varying(36) NOT NULL,
    classid character varying(36) NOT NULL,
    url character varying(150) NOT NULL
);
-- update (5 Apr 2025) - new table

CREATE TABLE mlforkidsdb.textclassifiers (
    id character varying(36) NOT NULL PRIMARY KEY,
    projectid character varying(36) NOT NULL,
    userid character varying(36) NOT NULL,
    head bytea,
    updated timestamp with time zone NOT NULL,
    trainingstarted timestamp with time zone,
    trainingfailed timestamp with time zone
);
-- update (1 Nov 2026) - new table

CREATE TABLE mlforkidsdb.tenants (
    id character varying(36) NOT NULL PRIMARY KEY,
    projecttypes character varying(34) DEFAULT 'text,imgtfjs,numbers,sounds'::character varying NOT NULL,
    maxusers smallint DEFAULT '8'::smallint NOT NULL,
    maxprojectsperuser smallint DEFAULT '3'::smallint NOT NULL,
    textclassifiersexpiry smallint DEFAULT '2'::smallint NOT NULL,
    ismanaged smallint DEFAULT '2'::smallint NOT NULL
);
-- update (2 Jan 2023)
-- ALTER TABLE tenants DROP COLUMN imageclassifiersexpiry;


CREATE TABLE mlforkidsdb.texttraining (
    id character(36) NOT NULL PRIMARY KEY,
    projectid character varying(36) NOT NULL,
    textdata character varying(1024) NOT NULL,
    label character varying(100)
);

-- CREATE TABLE mlforkidsdb.wausage (
--     id bigserial NOT NULL PRIMARY KEY,
--     recorded timestamp with time zone NOT NULL,
--     event character varying(16) NOT NULL,
--     outcome character varying(16) NOT NULL,
--     modelid character varying(52),
--     projectid character varying(36),
--     classid character varying(36),
--     tenanttype smallint,
--     language character varying(6),
--     labels smallint,
--     examples integer,
--     chars integer,
--     durationms integer,
--     source character varying(10) NOT NULL,
--     useragent character varying(200),
--     xuseragent character varying(50),
--     origin character varying(100),
--     country character varying(2),
--     method character varying(7),
--     fetchsite character varying(12),
--     fetchmode character varying(12),
--     referrer character varying(100)
-- );
-- update (31 Oct 2026) - deleted table

-- CREATE TABLE mlforkidsdb.textserviceusage (
--     id bigserial NOT NULL PRIMARY KEY,
--     recorded timestamp with time zone NOT NULL,
--     event character varying(16) NOT NULL,
--     outcome character varying(16) NOT NULL,
--     region character varying(16),
--     country character varying(2),
--     projectid character varying(36),
--     modelid character varying(36),
--     tenanttype smallint,
--     language character varying(6),
--     examples integer,
--     chars integer,
--     weightedchars real,
--     labels smallint,
--     durationms integer,
--     totalms integer,
--     attempt smallint,
--     retryafter integer,
--     source character varying(10)
-- );
-- update (3 Dec 2026) - deleted table

CREATE INDEX bluemixclassifiers_countnlcclassifiers ON mlforkidsdb.bluemixclassifiers USING btree (classid);
CREATE INDEX bluemixclassifiers_deletenlcclassifier ON mlforkidsdb.bluemixclassifiers USING btree (projectid, userid, classid, classifierid);
CREATE INDEX bluemixclassifiers_getclassifier ON mlforkidsdb.bluemixclassifiers USING btree (projectid, classifierid);
CREATE INDEX bluemixclassifiers_getservicecredentials ON mlforkidsdb.bluemixclassifiers USING btree (servicetype, classifierid, projectid, classid, userid);
CREATE INDEX bluemixcredentials_getbluemixcredentials ON mlforkidsdb.bluemixcredentials USING btree (classid, servicetype);
-- CREATE INDEX bluemixcredentialspool_getbluemixcredentials ON mlforkidsdb.bluemixcredentialspool USING btree (servicetype, lastfail);
CREATE INDEX imagetraining_getimagetraining ON mlforkidsdb.imagetraining USING btree (projectid, label, substr(imageurl, 250));
CREATE INDEX imagetraining_gettraininglabels ON mlforkidsdb.imagetraining USING btree (projectid);
CREATE INDEX numbersprojectsfields_getbyprojectid ON mlforkidsdb.numbersprojectsfields USING btree (userid, classid, projectid);
CREATE INDEX numbertraining_getnumbertraining ON mlforkidsdb.numbertraining USING btree (projectid, label);
CREATE INDEX projects_getcurrentlabels ON mlforkidsdb.projects USING btree (id, userid, classid);
CREATE INDEX projects_getprojectsbyuserid ON mlforkidsdb.projects USING btree (classid, userid, iscrowdsourced);
CREATE INDEX scratchkeys_findscratchkeys ON mlforkidsdb.scratchkeys USING btree (projectid, userid, classid);
CREATE INDEX scratchkeys_resetexpiredscratchkey ON mlforkidsdb.scratchkeys USING btree (classifierid, projectid);
CREATE INDEX scratchkeys_updatescratchkey ON mlforkidsdb.scratchkeys USING btree (id, userid, projectid, classid);
CREATE INDEX soundtraining_getsoundtraining ON mlforkidsdb.soundtraining USING btree (projectid, label);
CREATE INDEX soundtraining_gettraininglabels ON mlforkidsdb.soundtraining USING btree (projectid);
CREATE INDEX texttraining_gettraininglabels ON mlforkidsdb.texttraining USING btree (projectid);
CREATE INDEX texttraining_renametexttraining ON mlforkidsdb.texttraining USING btree (projectid, label);
-- update (8 Jan 2024) - new indexes
CREATE INDEX localprojects_getprojectsbyuserid ON mlforkidsdb.localprojects USING btree (userid);
CREATE INDEX localprojects_getprojectsbyclassid ON mlforkidsdb.localprojects USING btree (classid);
-- update (5 Apr 2025) - new indexes
CREATE INDEX taxinoclassifiers_getclassifiersbyuserid ON mlforkidsdb.taxinoclassifiers USING btree (userid);
CREATE INDEX taxinoclassifiers_getclassifiersbyclassid ON mlforkidsdb.taxinoclassifiers USING btree (classid);
CREATE INDEX taxinoclassifiers_deleteclassifiers ON mlforkidsdb.taxinoclassifiers USING btree (projectid, userid);
-- update (31 Oct 2026) - new indexes
-- CREATE INDEX bluemixclassifiers_countclassifiersbyuserid ON mlforkidsdb.bluemixclassifiers USING btree (userid, servicetype);
-- update (1 Nov 2026) - new indexes
CREATE UNIQUE INDEX textclassifiers_oneperproject ON mlforkidsdb.textclassifiers USING btree (projectid);
CREATE INDEX textclassifiers_deletebyuserid ON mlforkidsdb.textclassifiers USING btree (userid);
-- update (2 Nov 2026) - new indexes
--  (replaces bluemixcredentialspool_getbluemixcredentials, which can be dropped once this is in place)
CREATE INDEX bluemixcredentialspool_getpoolbatch ON mlforkidsdb.bluemixcredentialspool USING btree (poolid, servicetype, lastfail);
-- update (3 Nov 2026) - new indexes
--  (replaces bluemixclassifiers_countclassifiersbyuserid, which can be dropped once this is in place)
CREATE INDEX bluemixclassifiers_countmodelsbyuserid ON mlforkidsdb.bluemixclassifiers USING btree (userid);
-- update (3 Nov 2026) - redundant indexes
-- DROP INDEX bluemixclassifiers_countclassifiersbyuserid;
-- DROP INDEX bluemixcredentialspool_getbluemixcredentials;

ALTER DATABASE mlforkidsdb SET search_path to mlforkidsdb;

INSERT INTO mlforkidsdb.tenants (id, projecttypes, maxusers, maxprojectsperuser, textclassifiersexpiry, ismanaged)
    VALUES
        ('session-users', 'text,imgtfjs,numbers,sounds', 5, 1, 4, 0);
