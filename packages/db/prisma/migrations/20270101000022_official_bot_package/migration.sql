ALTER TABLE capability_installs ADD COLUMN "botId" text REFERENCES bots(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX capability_installs_bot_key ON capability_installs ("botId");
ALTER TABLE agent_skills ADD COLUMN "basedOn" jsonb;
ALTER TABLE routines ADD COLUMN "officialRoutineName" text;
-- Copies override an official skill for one bot. Existing personal names remain unique.
CREATE UNIQUE INDEX agent_skills_personal_name_key ON agent_skills ("spaceId","userId",lower(name)) WHERE "basedOn" IS NULL;
DROP INDEX "agent_skills_spaceId_userId_name_lower_key";
