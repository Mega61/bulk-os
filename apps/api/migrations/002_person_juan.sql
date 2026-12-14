-- openScale names readings by username ("juan daza"); normalise Juan's to the engine person.
UPDATE body_weight SET person = 'juan' WHERE source = 'openscale' AND person LIKE '%juan%' AND person <> 'juan';
