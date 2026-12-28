module ScreeningsHelper
  def program_filters
    days = @days.map do |day|
      selected = day == @day
      { ui: :button, label: day.strftime("%a %-d"), variant: selected ? :primary : :outline,
        href: root_path(day: day, period: @period), aria: { current: selected ? "date" : "false" } }
    end
    periods = { "all" => "All day", "early" => "Before 5", "late" => "After 5" }.map do |value, label|
      selected = value == @period
      { ui: :button, label: label, variant: selected ? :solid : :ghost,
        href: root_path(day: @day, period: value), aria: { current: selected ? "true" : "false" } }
    end
    { ui: :split, gap: :md, align: :center, children: [
      { ui: :cluster, gap: :xs, label: "Screening dates", children: days },
      { ui: :cluster, gap: :xs, label: "Time of day", children: periods }
    ] }
  end

  def film_card(shows)
    first = shows.first
    film = first.feature
    { ui: :card, media: poster(first), children: [
      { ui: :stack, gap: :xs, children: [
        { ui: :text, role: :muted, text: "#{film[:genre]}  ·  #{film[:minutes]} min" },
        { ui: :typography, variant: :h2, text: first.title }
      ] },
      { ui: :text, text: film[:synopsis] }
    ], footer_align: :start, footer: shows.map { |show| time_button(show) } }
  end

  def time_button(show)
    label = "#{show.showtime} · #{show.full? ? 'Full' : "$#{show.price}"}"
    { ui: :button, variant: :outline, label: label, accessible_label: "#{show.title}, #{label}",
      href: screening_path(show), disabled: show.full? }
  end

  def program
    return { ui: :empty, title: "No screenings scheduled", description: "Check back for our next program." } if @days.empty?

    listing = if @program.empty?
      { ui: :empty, title: "No films in this time window",
        actions: [{ ui: :button, label: "Show all times", href: root_path(day: @day) }] }
    else
      { ui: :grid, columns: "3", gap: :lg, min_cell: :card,
        children: @program.values.map { |shows| film_card(shows) } }
    end

    { ui: :stack, gap: :lg, children: [
      { ui: :typography, variant: :lead, text: "Bell Street Cinema  /  One screen, 24 seats." },
      program_filters,
      { ui: :separator, label: @day.strftime("%A, %B %-d · Choose a showtime (ET)") },
      listing
    ] }
  end
end
