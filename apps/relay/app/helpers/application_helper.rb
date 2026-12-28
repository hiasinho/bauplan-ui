module ApplicationHelper
  include BauplanUI::Helper

  def relay_navigation
    section = case controller_name
    when "offer_desk" then :cover
    when "sessions" then :profile
    else action_name == "on_air" ? :air : :week
    end
    {
      ui: :app_shell, width: :wide, label: "Relay navigation",
      brand: { title: "Relay", href: root_path, icon: "radio", detail: "103.7 FM · Community radio" },
      header: [{ ui: :split, width: :full, align: :center, gap: :xs, children: [
        caption("RELAY  /  103.7 FM"),
        button(current_staffer.name, new_session_path, variant: :ghost, icon: "user", size: :sm,
          accessible_label: "#{current_staffer.name} · Switch profile")
      ] }],
      groups: [
        { links: [
          { label: "My week", href: root_path, icon: "calendar", primary: true, current: section == :week },
          { label: "On air", href: on_air_path, icon: "radio", primary: true, current: section == :air },
          { label: "Cover desk", href: offers_path, icon: "repeat-2", primary: true, current: section == :cover }
        ] }
      ]
    }
  end

  def relay_page(title, description = nil, width: :wide, actions: [], eyebrow: nil)
    content_for :title, "#{title} · Relay"
    header = [{ ui: :page_header, title:, description:, actions: }.compact]
    header.unshift(caption(eyebrow)) if eyebrow
    { ui: :page, width:, header: }
  end

  def words(text, role = :body)
    { ui: :text, role:, text: }
  end

  def caption(text)
    words(text, :caption)
  end

  def pile(children, gap: :md, **options)
    { ui: :stack, gap:, children:, **options }
  end

  def button(label, href = nil, variant: :outline, **options)
    { ui: :button, label:, variant:, **options }.merge(href ? { href: } : {})
  end

  def link_node(label, href, **options)
    { ui: :link, label:, href:, **options }
  end

  def status_badge(label, tone = :neutral)
    { ui: :badge, label:, tone:, dot: true }
  end

  def empty_panel(title, description, icon:, actions: [])
    { ui: :empty, title:, description:, icon:, actions: }
  end

  def local_day(dateish)
    dateish.strftime("%A, %b %-d")
  end

  def broadcast_time(time)
    time.strftime("%-I:%M %p").downcase
  end

  def shift_time(shift)
    start_label = broadcast_time(shift.starts_at)
    start_label = start_label.delete_suffix(" #{shift.starts_at.strftime('%p').downcase}") if shift.starts_at.strftime("%p") == shift.ends_at.strftime("%p")
    "#{start_label}–#{broadcast_time(shift.ends_at)}"
  end

  def airtime(shift)
    "#{local_day(shift.starts_at)} · #{shift_time(shift)}"
  end

  def week_label(week)
    "#{week.strftime('%b %-d')} – #{(week + 6).strftime('%b %-d')}"
  end

  def live?(shift)
    shift.starts_at <= StationClock.now && StationClock.now < shift.ends_at
  end

  def week_status(shift)
    if shift.open_offer
      status_badge("Cover requested", :warning)
    elsif shift.claimed_offer
      status_badge("Covering", :accent)
    elsif live?(shift) && shift.broadcast?
      status_badge("On air now", :positive)
    end
  end

  def live_card(live)
    current = if live
      { ui: :media_row, src: "/relay-signal.svg", label: live.programme,
        detail: "#{live.staffer.name} · Until #{broadcast_time(live.ends_at)}" }
    else
      words("No programme is on air right now.")
    end
    { ui: :card, label: "On air now",
      children: [pile([status_badge(live ? "On air now" : "Off air", live ? :positive : :neutral), current], gap: :sm, align: :start)],
      footer: [link_node("Today’s broadcast schedule", on_air_path, trailing: "arrow-right")] }
  end

  def next_shift_card(shift)
    if shift
      { ui: :card, label: "Your next shift", children: [
        pile([caption("YOUR NEXT SHIFT"), words(shift.programme, :heading), words("#{airtime(shift)} · #{shift.studio}", :muted)], gap: :xs)
      ], footer: [link_node("Open shift", shift_path(shift), trailing: "arrow-right")] }
    else
      { ui: :card, label: "Your next shift", children: [
        pile([caption("YOUR NEXT SHIFT"), words("You’re clear this week", :heading), words("No more shifts on your rota.", :muted)], gap: :xs)
      ], footer: [link_node("See who needs cover", offers_path, trailing: "arrow-right")] }
    end
  end

  def personal_week(shifts)
    return empty_panel("No shifts on your rota", "You can pick up a shift from another volunteer at the cover desk.",
      icon: "calendar", actions: [button("Visit cover desk", offers_path)]) if shifts.empty?

    pile(shifts.group_by { |shift| shift.starts_at.to_date }.map do |day, slots|
      pile([words(local_day(day) + (day == StationClock.today ? " · Today" : ""), :heading),
        pile(slots.map do |shift|
          { ui: :item, variant: :outline, title: shift.programme, href: shift_path(shift),
            description: "#{shift_time(shift)} · #{shift.broadcast? ? shift.studio : "Off-air · #{shift.studio}"}",
            badge: week_status(shift) }.compact
        end, gap: :xs)], gap: :xs)
    end, gap: :lg)
  end

  def schedule_controls(day)
    { ui: :cluster, gap: :xs, children: [
      button("Previous day", on_air_path(date: (day - 1).iso8601), icon: "arrow-left", icon_only: true, disabled: day <= Date.new(2000, 1, 2)),
      button("Today", on_air_path, variant: day == StationClock.today ? :primary : :outline),
      button("Next day", on_air_path(date: (day + 1).iso8601), icon: "arrow-right", icon_only: true, disabled: day >= Date.new(2100, 12, 30))
    ] }
  end

  def day_rundown(shifts)
    return empty_panel("Nothing scheduled that day", "Choose another day to see who’s in Studio A.", icon: "radio",
      actions: [button("Return to today", on_air_path, variant: :primary)]) if shifts.empty?

    { ui: :timeline, variant: :panel, items: shifts.map do |shift|
      active = live?(shift)
      { title: shift.programme, timestamp: shift_time(shift), meta: "#{shift.staffer.name} · #{shift.studio}",
        description: shift.format, tone: active ? :positive : :neutral, icon: active ? "radio" : "clock",
        badge: active ? status_badge("On air now", :positive) : (status_badge("Cover requested", :warning) if shift.open_offer),
        actions: if shift.staffer_id == current_staffer.id
          [button("Open my shift", shift_path(shift), variant: :ghost, size: :sm,
            accessible_label: "Open my shift: #{shift.programme}")]
        elsif shift.open_offer
          [link_node("Review cover request", offer_path(shift.open_offer))]
        end }.compact
    end }
  end

  def cover_list(offers)
    return empty_panel("No open cover requests", "If a volunteer needs cover, their shift will appear here.",
      icon: "repeat-2", actions: [button("Return to my week", root_path)]) if offers.empty?

    pile(offers.map do |offer|
      own = offer.offered_by_id == current_staffer.id
      { ui: :item, variant: :outline, title: offer.shift.programme, href: offer_path(offer),
        description: [{ strong: airtime(offer.shift) }, " · #{own ? 'Your request' : offer.offered_by.name}"],
        badge: status_badge(own ? "Yours" : "Cover needed", own ? :neutral : :warning) }
    end, gap: :sm)
  end

  def cover_history(offers)
    return words("Claimed and withdrawn shifts you were part of will appear here.", :muted) if offers.empty?

    pile(offers.map do |offer|
      claimed = offer.status == "claimed"
      { ui: :item, variant: :outline, title: offer.shift.programme, href: offer_path(offer),
        description: "#{airtime(offer.shift)}#{claimed ? " · Claimed by #{offer.claimed_by.name}" : ""}",
        badge: status_badge(claimed ? "Claimed" : "Withdrawn", claimed ? :positive : :neutral) }
    end, gap: :sm)
  end
end
