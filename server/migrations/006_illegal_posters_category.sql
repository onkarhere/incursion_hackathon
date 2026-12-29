DO $$
DECLARE
  pmc_id uuid;
  existing_rule record;
BEGIN
  -- Fresh isolated test schemas have no departments yet.
  IF NOT EXISTS (SELECT 1 FROM departments) THEN
    RAISE NOTICE 'Skipping Illegal Posters rule: departments are not seeded yet.';
    RETURN;
  END IF;

  -- A populated database must have an active PMC department.
  SELECT id
  INTO pmc_id
  FROM departments
  WHERE code = 'PMC'
    AND is_active = true;

  IF pmc_id IS NULL THEN
    RAISE EXCEPTION
      'Cannot add Illegal Posters SLA: active PMC department not found.';
  END IF;

  -- Do not silently overwrite an existing category rule.
  SELECT department_id, resolution_hours, followup_hours, is_active
  INTO existing_rule
  FROM sla_rules
  WHERE category = 'posters';

  IF FOUND THEN
    IF existing_rule.department_id IS DISTINCT FROM pmc_id
       OR existing_rule.resolution_hours <> 72
       OR existing_rule.followup_hours <> 48
       OR existing_rule.is_active IS NOT TRUE THEN
      RAISE EXCEPTION
        'Existing posters SLA rule conflicts with the expected PMC 72-hour configuration.';
    END IF;
  ELSE
    INSERT INTO sla_rules (
      name,
      category,
      department_id,
      resolution_hours,
      followup_hours,
      escalate_after_hours
    )
    VALUES (
      'Illegal Posters default',
      'posters',
      pmc_id,
      72,
      48,
      ARRAY[24, 48, 72]
    );
  END IF;
END;
$$;