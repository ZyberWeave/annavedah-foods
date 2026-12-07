-- Apply the revised catalogue prices without replacing product records or stock.
-- Existing pack labels and costs are retained. New packs start disabled.
DO $$
BEGIN
  LOCK TABLE annavedah.products IN SHARE ROW EXCLUSIVE MODE;

  INSERT INTO annavedah.products (
    slug, name, name_hindi, local_name, category, image, description, usage,
    benefits, highlights, pack_prices, active, stock, display_order
  )
  SELECT
    draft.slug, draft.name, draft.name, draft.local_name, draft.category, draft.image,
    draft.description, draft.usage, '[]', '[]', '[]', false, 0,
    (SELECT COALESCE(MAX(display_order), -1) FROM annavedah.products)
      + ROW_NUMBER() OVER (ORDER BY draft.slug)
  FROM (VALUES
    ('khapli-gahu', 'Khapli Wheat (Khapli Gahu)', 'Khapli Gahu', 'Grains',
      '/Products/grains/Khapli Gahu.webp', 'Whole Khapli wheat, also known as emmer wheat.',
      'Mill into flour for rotis, chapatis or baking.'),
    ('toor-dal', 'Toor Dal', 'Gawran Toor Dal', 'Pulses',
      '/Products/grains/Toor Dal.webp', 'Split pigeon peas for everyday cooking.',
      'Rinse and cook for dal, amti or sambar.'),
    ('chavli', 'Chavli', 'Chavli', 'Pulses',
      '/Products/grains/Chavli.webp', 'Black-eyed peas for traditional dishes.',
      'Soak and cook for usal, curries or salads.'),
    ('raw-forest-honey', 'Honey', 'Madh', 'Essentials',
      '/Products/essentials/Honey.webp', 'Honey for everyday pantry use.',
      'Use in drinks, dressings or breakfast bowls.')
  ) AS draft(slug, name, local_name, category, image, description, usage)
  WHERE NOT EXISTS (SELECT 1 FROM annavedah.products WHERE slug = draft.slug);

  WITH requested(slug, size, grams, price, stage_if_missing) AS (
    VALUES
      ('indrayani-rice', '1kg', 1000, 80, false),
      ('indrayani-rice', '2kg', 2000, 160, false),
      ('indrayani-rice', '5kg', 5000, 375, false),
      ('unpolished-indrayani-rice', '1kg', 1000, 90, false),
      ('unpolished-indrayani-rice', '2kg', 2000, 180, false),
      ('unpolished-indrayani-rice', '5kg', 5000, 425, false),
      ('maldandi-gawran-jowari', '1kg', 1000, 115, false),
      ('maldandi-gawran-jowari', '2kg', 2000, 230, false),
      ('maldandi-gawran-jowari', '5kg', 5000, 500, false),
      ('dagadi-jowari', '1kg', 1000, 125, false),
      ('dagadi-jowari', '2kg', 2000, 250, false),
      ('dagadi-jowari', '5kg', 5000, 600, false),
      ('lokwan-gahu', '1kg', 1000, 60, false),
      ('lokwan-gahu', '2kg', 2000, 120, false),
      ('lokwan-gahu', '5kg', 5000, 275, false),
      ('bajra', '1kg', 1000, 60, false),
      ('bajra', '2kg', 2000, 120, false),
      ('bajra', '5kg', 5000, 275, false),
      ('ragi', '1kg', 1000, 90, false),
      ('ragi', '2kg', 2000, 180, false),
      ('ragi', '5kg', 5000, 425, false),
      ('pivala-mung', '500gm', 500, 135, false),
      ('pivala-mung', '1000gm', 1000, 270, false),
      ('hirve-mung', '500gm', 500, 80, false),
      ('hirve-mung', '1000gm', 1000, 160, false),
      ('matki', '500gm', 500, 140, false),
      ('matki', '1000gm', 1000, 275, false),
      ('rajma', '500gm', 500, 115, false),
      ('rajma', '1000gm', 1000, 230, false),
      ('chana-dal', '500gm', 500, 70, false),
      ('chana-dal', '1000gm', 1000, 140, false),
      ('harbhara', '500gm', 500, 80, false),
      ('harbhara', '1000gm', 1000, 160, false),
      ('masoor', '500gm', 500, 100, false),
      ('masoor', '1000gm', 1000, 200, false),
      ('urad-dal', '500gm', 500, 105, false),
      ('urad-dal', '1000gm', 1000, 210, false),
      ('kala-ghevda', '500gm', 500, 88, false),
      ('kala-ghevda', '1000gm', 1000, 175, false),
      ('kala-ghevda-dal', '500gm', 500, 88, false),
      ('kala-ghevda-dal', '1000gm', 1000, 175, false),
      ('hulga', '500gm', 500, 85, false),
      ('hulga', '1000gm', 1000, 170, false),
      ('gavran-dhane', '500gm', 500, 110, false),
      ('gavran-dhane', '1000gm', 1000, 220, false),
      ('kadve-waal', '500gm', 500, 155, false),
      ('kadve-waal', '1000gm', 1000, 310, false),
      ('lal-chavli', '500gm', 500, 110, false),
      ('lal-chavli', '1000gm', 1000, 220, false),
      ('a2-desi-cow-ghee', '500gm', 500, 1150, false),
      ('a2-desi-cow-ghee', '1000gm', 1000, 2350, false),
      ('gulkand', '250gm', 250, 200, false),
      ('gulkand', '500gm', 500, 375, false),
      ('raw-mango-pickle', '250gm', 250, 200, false),
      ('raw-mango-pickle', '550gm', 550, 375, true),
      ('raw-mango-pickle', '750gm', 750, 550, true),
      ('khapli-gahu', '1kg', 1000, 115, true),
      ('khapli-gahu', '2kg', 2000, 230, true),
      ('khapli-gahu', '5kg', 5000, 550, true),
      ('toor-dal', '500gm', 500, 88, true),
      ('toor-dal', '1000gm', 1000, 175, true),
      ('chavli', '500gm', 500, 80, true),
      ('chavli', '1000gm', 1000, 160, true),
      ('raw-forest-honey', '250gm', 250, 200, true)
  ),
  targets AS (
    SELECT id, slug, price, original_price, pack_prices::jsonb AS packs
    FROM annavedah.products
    WHERE slug IN (SELECT slug FROM requested)
  ),
  current_packs AS (
    SELECT target.id, target.slug, p.pack, p.position,
      regexp_replace(lower(regexp_replace(p.pack->>'size', '\s+', '', 'g')), 'gm$', 'g') AS size
    FROM targets target
    CROSS JOIN LATERAL jsonb_array_elements(target.packs) WITH ORDINALITY AS p(pack, position)
  ),
  matched AS (
    SELECT current_packs.*, requested.grams, requested.price
    FROM current_packs
    LEFT JOIN requested ON requested.slug = current_packs.slug
      AND current_packs.size IN (
        requested.grams::text || 'g',
        (requested.grams::numeric / 1000)::decimal(10,3)::text || 'kg',
        trim_scale(requested.grams::numeric / 1000)::text || 'kg'
      )
  ),
  merged AS (
    SELECT id, 0 AS is_new, position,
      CASE WHEN price IS NULL THEN pack ELSE pack || jsonb_build_object('price', price) END AS pack
    FROM matched
    UNION ALL
    SELECT targets.id, 1, requested.grams,
      jsonb_build_object('size', requested.size, 'price', requested.price, 'buyPrice', 0, 'available', false)
    FROM targets
    JOIN requested USING (slug)
    WHERE requested.stage_if_missing
      AND (targets.packs <> '[]'::jsonb OR targets.price = 0)
      AND NOT EXISTS (SELECT 1 FROM matched WHERE matched.id = targets.id AND matched.grams = requested.grams)
  ),
  revised AS (
    SELECT id,
      jsonb_agg(pack ORDER BY is_new, position) AS packs,
      array_agg((pack->>'price')::integer ORDER BY is_new, position)
        FILTER (WHERE pack->>'available' IS DISTINCT FROM 'false') AS visible_prices
    FROM merged
    GROUP BY id
  )
  UPDATE annavedah.products p
  SET pack_prices = revised.packs::text,
    price = COALESCE(revised.visible_prices[1], 0),
    original_price = CASE
      WHEN targets.original_price = 0 OR targets.original_price = (
        SELECT (pack->>'price')::integer
        FROM current_packs
        WHERE id = p.id AND pack->>'available' IS DISTINCT FROM 'false'
        ORDER BY position DESC LIMIT 1
      ) THEN COALESCE(revised.visible_prices[cardinality(revised.visible_prices)], 0)
      ELSE targets.original_price
    END,
    updated_at = now()
  FROM revised JOIN targets USING (id)
  WHERE p.id = revised.id AND targets.packs IS DISTINCT FROM revised.packs;

  UPDATE annavedah.products
  SET name = 'Hirve Mung',
    name_hindi = 'Hirve Mung',
    local_name = 'Gawran Hirve Moog',
    image = '/Products/lifestyle/Hirve-Mung-Lifestyle.webp',
    updated_at = now()
  WHERE slug = 'hirve-mung'
    AND (name, name_hindi, local_name, image) IS DISTINCT FROM
      ('Hirve Mung', 'Hirve Mung', 'Gawran Hirve Moog', '/Products/lifestyle/Hirve-Mung-Lifestyle.webp');
END $$;
