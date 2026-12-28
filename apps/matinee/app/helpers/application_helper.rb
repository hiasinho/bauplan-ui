module ApplicationHelper
  include BauplanUI::Helper

  def masthead
    brand = if current_page?(root_path)
      { ui: :typography, variant: :h1, text: "Matinee", tone: :accent }
    else
      { ui: :button, href: root_path, label: "Matinee", icon: "arrow-left", variant: :outline }
    end
    [{ ui: :split, align: :center, children: [
      brand, { ui: :button, label: "My bookings", href: bookings_path, variant: :solid }
    ] }] + flash.map { |key, message| { ui: :alert, title: message, tone: key == "notice" ? :positive : :warning } }
  end

  def visiting
    { ui: :accordion, variant: :plain, items: [
      { title: "Visiting Bell Street Cinema", children: [
        { ui: :text, text: "16 Bell Street · Take the garden gate beside the bakery. Our single screen has 24 seats. Doors open 15 minutes before each film." },
        { ui: :text, text: "All times are Eastern. Pick up tickets at the desk under your booking name. No online payment or email. You can cancel here until the film starts." }
      ] }
    ] }
  end

  def poster(show)
    { ui: :artwork, src: "/prints/#{show.film}.svg", ratio: :wide, alt: "" }
  end

  def return_to_program
    { ui: :link, label: "Other showtimes", href: root_path(day: @screening.starts_at.to_date) }
  end
end
