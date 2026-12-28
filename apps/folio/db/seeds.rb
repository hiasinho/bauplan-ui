# Invented people, clients and jobs with fixed dates. Safe to run again.
return if User.exists?

ines = User.create!(name: "Ines Varga", role: "clerk")
tomas = User.create!(name: "Tomas Reyes", role: "clerk")
odile = User.create!(name: "Odile Brandt", role: "manager")

clients = {
  theatre: ["Harbour Light Theatre", "Priya Nandakumar"],
  bakery: ["Oat & Ember Bakery", "Jonas Feld"],
  museum: ["Museum of Coastal Trades", "Wilhelmina Okonkwo-Lindqvist"],
  school: ["Saltmarsh Primary School", "Dara Quill"],
  brewery: ["Longshore Brewing", "Marek Oyelaran"],
  festival: ["The Northern Estuary Festival of Printmaking, Letterforms and Small Presses", "Cosima Abernathy"]
}.transform_values { |name, contact| Client.create!(name:, contact:) }

clock = Time.utc(2027, 1, 4, 9, 0)

add = lambda do |clerk, client, title, lines, valid_until, history, tax_rate: "8.25", notes: ""|
  estimate = Estimate.new(clerk:)
  payload = {"client_id" => clients.fetch(client).id, "title" => title, "valid_until" => valid_until, "tax_rate" => tax_rate, "notes" => notes,
             "lines_attributes" => lines.map { |description, quantity, unit_price| {description:, quantity:, unit_price:} }}
  estimate.refill!(payload, context: :review)
  [["created", clerk]].concat(history).each do |action, user, note|
    clock += 97.minutes
    estimate.events.create!(action:, user:, note:, total_cents: estimate.total_cents, created_at: clock)
  end
  status = {"created" => "draft", "saved" => "draft", "recalled" => "draft"}.fetch(estimate.events.last.action) { estimate.events.last.action }
  estimate.update!(status:, created_at: clock, updated_at: clock)
end

add.(ines, :theatre, "Winter season posters, A2", [["A2 poster, 170 gsm silk, 4/0", "400", "1.18"], ["Delivery to stage door", "1", "35"]],
     "2027-02-05", [["sent", ines], ["approved", odile, "Good margin. Go ahead."]])
add.(tomas, :bakery, "Loyalty cards, rounded corners", [["85 × 55 mm card, 400 gsm uncoated, 2/1", "5000", "0.0425"], ["Rounded corners, 3 mm", "5000", "0.008"]],
     "2027-02-08", [["sent", tomas], ["approved", odile]])
add.(ines, :museum, "Gallery guide, 32 pages", [["32 pp self-cover guide, 210 × 210 mm, 150 gsm silk", "1200", "2.365"], ["Proof set", "1", "48"]],
     "2027-01-29", [["sent", ines], ["declined", odile, "Quote the 120 gsm uncoated stock as well. Their last guide used it."]], tax_rate: "0",
     notes: "Tax exempt. Certificate on file.")
add.(tomas, :school, "Reading diaries for the spring term", [["A5 diary, 64 pp, wire bound, 1/1", "360", "2.09"]],
     "2027-02-12", [["sent", tomas]])
add.(ines, :brewery, "Can labels, three designs", [["Waterproof label, 200 × 90 mm, matt", "7500", "0.0735"], ["Plate set", "3", "62.50"], ["Colour match to Longshore teal", "1", "85"]],
     "2027-02-15", [["sent", ines]], notes: "Labels ship on 76 mm cores.\n\nPrice holds for all three designs in one run.")
add.(tomas, :festival, "Festival wayfinding: banners, floor graphics and volunteer maps",
     [["Double-sided mesh banner, 850 × 2400 mm, hemmed with eyelets, for the quayside route between the ferry terminal and the letterpress hall", "14", "96.40"],
      ["Anti-slip floor graphic, per square metre", "22.75", "41.80"], ["Folded map, A3 to A6, 115 gsm recycled, 4/4", "12500", "0.1185"], ["Night installation, two people", "1", "640"]],
     "2027-02-19", [["sent", tomas]], notes: "Installation is on the night of 11 March. Access through the north gate only.")
add.(ines, :theatre, "Autumn programme, 48 pages", [["48 pp saddle-stitched programme, 148 × 210 mm, 130 gsm silk, 4/4", "2500", "1.4275"], ["Cover, 250 gsm silk, matt laminate", "2500", "0.312"], ["Hard-copy proof", "2", "24.50"]],
     "2027-02-26", [], notes: "Artwork due ten working days before delivery.")
add.(tomas, :museum, "Object labels, foam-backed", [["Label, 120 × 80 mm, 5 mm foam", "86", "1.95"]], "2027-02-22", [], tax_rate: "0")
add.(ines, :bakery, "Paper bags, one colour", [["Kraft bag, 180 × 250 mm, 1/0", "10000", "0.0615"]], "2027-02-24", [["sent", ines], ["recalled", ines]])
