# frozen_string_literal: true

# Demo data for the fictional Northbank Tool Library. Every person, address and
# phone number is invented (.example domains, numbers reserved for fiction).
#
# Seeds only an empty database, all or nothing, so running it again changes
# nothing. TOOLROOM_PASSWORD is the shared password for both demo operators:
#   manager@northbank.example   manager
#   desk@northbank.example      desk staff
#
# History is replayed day by day through the same methods the desk uses. That
# keeps return dates real and lets every domain rule check the data.
require "active_support/testing/time_helpers"

module NorthbankSeeds
  extend ActiveSupport::Testing::TimeHelpers

  TOOLS = [
    ["DRL-01", "Cordless drill, 18 V", "Drilling", "Two batteries, charger and a 13-piece bit set."],
    ["DRL-02", "SDS hammer drill", "Drilling", "For masonry only. Depth stop is in the lid pocket."],
    ["DRL-03", "Right-angle drill", "Drilling", nil],
    ["SAW-01", "Circular saw, 190 mm", "Sawing", "Lend with the guide rail and two clamps."],
    ["SAW-02", "Jigsaw", "Sawing", "Borrowers buy their own blades (T-shank)."],
    ["SAW-03", "Sliding mitre saw with folding stand", "Sawing", "Needs two people to lift. Check the car boot is at least 110 cm wide."],
    ["SND-01", "Random orbit sander", "Sanding", "125 mm discs. Empty the dust bag on return."],
    ["SND-02", "Belt sander", "Sanding", nil],
    ["LAD-01", "Double extension ladder, 5 m, with stand-off bracket and rubber feet", "Ladders", "Roof rack required. Count both straps on return."],
    ["LAD-02", "Step ladder, 8 tread", "Ladders", nil],
    ["GDN-01", "Hedge trimmer", "Garden", "Blade cover must be on when it leaves the desk."],
    ["GDN-02", "Grass strimmer", "Garden", "Comes with a spare spool and face shield."],
    ["GDN-03", "Wheelbarrow", "Garden", nil],
    ["GDN-04", "Post-hole digger", "Garden", nil],
    ["GDN-05", "Garden shredder", "Garden", "Branches up to 40 mm. Goggles are in the hopper bag."],
    ["MSR-01", "Laser level", "Measuring", "Tripod and wall bracket in the case."],
    ["MSR-02", "Damp meter", "Measuring", nil],
    ["DEC-01", "Wallpaper steamer", "Decorating", "Descale after every tenth loan."],
    ["DEC-02", "Heat gun", "Decorating", "Four nozzles."],
    ["CLN-01", "Pressure washer", "Cleaning", "Drain the hose before storing."],
    ["CLN-02", "Carpet cleaner", "Cleaning", nil],
    ["TIL-01", "Wet tile cutter", "Tiling", "Replacement parts are no longer made."]
  ].freeze

  MEMBERS = [
    [:amara, "Amara Oduya", "amara.oduya@mail.example", "07700 900114", nil],
    [:ben, "Ben Hartnoll", "ben.hartnoll@mail.example", "07700 900127", "Prefers a text to a call."],
    [:carys, "Carys Penhallow", "carys@penhallow.example", "01632 960138", nil],
    [:dev, "Dev Rathore", "dev.rathore@mail.example", "07700 900142", nil],
    [:elif, "Elif Karaca", "elif.karaca@mail.example", "07700 900156", "Collects on Saturdays."],
    [:florence, "Florence Featherstonehaugh-Montgomery", "florence.featherstonehaugh-montgomery@mail.example", "01632 960163", nil],
    [:gus, "Gus Lindqvist", "gus.lindqvist@mail.example", "07700 900175", nil],
    [:hana, "Hana Mori", "hana.mori@mail.example", "07700 900181", nil],
    [:iwan, "Iwan Prosser", "iwan.prosser@mail.example", "01632 960194", "Runs the repair café on the first Sunday."],
    [:allotment, "Riverside Allotment Association", "shed@riverside-allotments.example", "01632 960107", "Group account. Any committee member can collect."],
    [:joel, "Joel Abara", "joel.abara@mail.example", "07700 900203", nil],
    [:kit, "Kit Sorrell", "kit.sorrell@mail.example", "07700 900219", "Moved away. Reopen the account if they come back."],
    [:lowri, "Lowri Beddoe", "lowri.beddoe@mail.example", "07700 900226", "Paused at the member's request."]
  ].freeze

  # code, member, desk operator, day out, day due, day back, return note, fault found.
  # Days count from today: -3 is three days ago. No day back means still out.
  LOANS = [
    ["TIL-01", :kit, :manager, -96, -89, -90, "Motor cuts out when warm.", nil],
    ["GDN-03", :allotment, :desk, -74, -60, -61, "Cleaned and dry.", nil],
    ["SAW-02", :lowri, :desk, -66, -59, -57, "Two days late, sent a message first.", nil],
    ["DRL-01", :hana, :desk, -52, -45, -46, "Both batteries back and charged.", nil],
    ["CLN-01", :joel, :manager, -45, -38, -38, "Lance leaks at the trigger.", "Lance drips at the trigger when the pump is under pressure."],
    ["LAD-02", :gus, :desk, -40, -33, -34, nil, nil],
    ["SND-02", :iwan, :desk, -33, -26, -27, "Belt is worn. Fit a new one next time.", nil],
    ["DEC-01", :carys, :desk, -30, -23, -23, "Descaled.", nil],
    ["GDN-01", :ben, :desk, -26, -12, nil, nil, nil],
    ["LAD-01", :florence, :manager, -17, -3, nil, nil, nil],
    ["GDN-05", :dev, :desk, -16, -9, -8, "Jammed twice on green wood.", "Blades are blunt and the feed jams on anything over 20 mm."],
    ["DRL-02", :elif, :desk, -8, -1, nil, nil, nil],
    ["SAW-01", :amara, :desk, -7, 0, nil, nil, nil],
    ["MSR-01", :iwan, :desk, -7, 0, nil, nil, nil],
    ["SND-01", :hana, :manager, -6, 1, nil, nil, nil],
    ["GDN-04", :allotment, :desk, -4, 3, nil, nil, nil],
    ["DRL-01", :joel, :desk, -3, -1, -1, "One battery left on charge.", nil],
    ["DEC-01", :gus, :desk, -1, 6, nil, nil, nil],
    ["GDN-03", :allotment, :desk, -1, 13, nil, nil, nil]
  ].freeze

  # Repairs opened on the bench rather than at return, and every completion.
  REPAIRS = [
    ["LAD-02", -20, "Rivet missing on the third tread."],
    ["SAW-03", -11, "Fence sits 2 degrees out of square, so every mitre leaves a gap. Try the adjustment screws first, then order a replacement fence from the supplier."],
    ["DEC-02", -2, "Lowest heat setting does nothing."]
  ].freeze
  COMPLETIONS = [
    ["CLN-01", -31, "Replaced the trigger seal and ran it for ten minutes."],
    ["LAD-02", -14, "New rivet fitted. Load tested by two people."]
  ].freeze

  RETIRED = {"TIL-01" => -85}.freeze
  SUSPENDED = {kit: -80, lowri: -50}.freeze
  OPENING_DAY = -120

  module_function

  def run
    return unless Rails.env.development?

    if [Operator, Member, Tool, Loan, Repair].any?(&:exists?)
      puts "Northbank Tool Library: the database already has records, nothing changed."
      return
    end

    password = ENV.fetch("TOOLROOM_PASSWORD")
    today = Date.current
    ApplicationRecord.transaction { replay(password, today) }
    puts "Northbank Tool Library: #{Tool.count} tools, #{Member.count} members, " \
      "#{Loan.open.count} open loans, #{Repair.open.count} open repairs."
  end

  def replay(password, today)
    staff, tools, members = {}, {}, {}

    on(today + OPENING_DAY) do
      staff[:manager] = Operator.create!(name: "Marnie Vale", email: "manager@northbank.example", password: password, manager: true)
      staff[:desk] = Operator.create!(name: "Toby Reeve", email: "desk@northbank.example", password: password, manager: false)
      TOOLS.each { |code, name, category, notes| tools[code] = Tool.create!(code:, name:, category:, notes:) }
      MEMBERS.each { |key, name, email, phone, notes| members[key] = Member.create!(name:, email:, phone:, notes:) }
    end

    timeline(staff, tools, members, today).sort_by.with_index { |(day, _), index| [day, index] }.each do |day, event|
      on(today + day, &event)
    end
  end

  # [day, event] pairs. Returns and completions are listed first, so a tool that
  # comes back in the morning can leave again the same day.
  def timeline(staff, tools, members, today)
    open_loans = {}
    returns = LOANS.each_with_index.filter_map do |(_, _, desk, _, _, back, note, issue), index|
      next unless back

      [back, -> {
        loan = open_loans.fetch(index)
        loan.check_in(note: note, issue: issue, operator: staff.fetch(desk)) || raise(ActiveRecord::RecordInvalid.new(loan))
      }]
    end
    completions = COMPLETIONS.map do |code, day, resolution|
      [day, -> {
        repair = Repair.open.find_by!(tool: tools.fetch(code))
        repair.complete(resolution: resolution) || raise(ActiveRecord::RecordInvalid.new(repair))
      }]
    end
    checkouts = LOANS.each_with_index.map do |(code, member, desk, out, due, *), index|
      [out, -> {
        open_loans[index] = Loan.create!(tool: tools.fetch(code).reload, member: members.fetch(member),
          operator: staff.fetch(desk), checked_out_on: Date.current, due_on: today + due)
      }]
    end
    repairs = REPAIRS.map do |code, day, issue|
      [day, -> { Repair.create!(tool: tools.fetch(code).reload, operator: staff.fetch(:manager), issue:, opened_on: Date.current) }]
    end
    closures = RETIRED.map { |code, day| [day, -> { tools.fetch(code).reload.update!(retired: true) }] } +
      SUSPENDED.map { |key, day| [day, -> { members.fetch(key).reload.update!(suspended: true) }] }

    returns + completions + checkouts + repairs + closures
  end

  # Late morning on the given day, or the real time today so nothing is dated ahead.
  def on(day, &event)
    return event.call if day >= Date.current

    travel_to(day.in_time_zone.change(hour: 11), &event)
  end
end unless defined?(NorthbankSeeds) # quiet when tests load the seeds twice

NorthbankSeeds.run
