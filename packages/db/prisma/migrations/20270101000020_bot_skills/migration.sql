CREATE TABLE "bot_skills" (
  "botId" TEXT NOT NULL REFERENCES "bots"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "skillId" TEXT NOT NULL REFERENCES "agent_skills"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  PRIMARY KEY ("botId", "skillId")
);
CREATE INDEX "bot_skills_skillId_idx" ON "bot_skills"("skillId");

ALTER TABLE "bot_skills" ENABLE ROW LEVEL SECURITY;
CREATE POLICY bot_skills_system ON "bot_skills" USING ((SELECT app_rls_bypass()));
CREATE POLICY bot_skills_read ON "bot_skills" FOR SELECT USING (
  EXISTS (SELECT 1 FROM bots WHERE id = "botId" AND "spaceId" = current_setting('app.space_id', true))
);
-- A linked skill can originate in another Space. Grant reads only for links visible in this Space.
CREATE POLICY agent_skills_linked_read ON "agent_skills" FOR SELECT USING (
  EXISTS (SELECT 1 FROM bot_skills WHERE "skillId" = agent_skills.id)
);
