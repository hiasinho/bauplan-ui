module ApplicationHelper
  include BauplanUI::Helper

  STATUS_TONES = {"draft" => :neutral, "sent" => :accent, "approved" => :positive, "declined" => :danger}.freeze

  def money(cents) = number_to_currency(BigDecimal(cents) / 100)

  # Unit prices keep fractions of a cent: $0.085, but $12.50 rather than $12.5.
  def unit_price(price)
    number_to_currency(price, precision: [2, price.to_s("F").split(".").last.sub(/0+\z/, "").length].max)
  end

  def amount(quantity) = number_with_precision(quantity, precision: 2, strip_insignificant_zeros: true, delimiter: ",")
  def day(date) = date ? date.strftime("%-d %b %Y") : "Not set"
  def moment(time) = time.strftime("%-d %b %Y, %H:%M")

  def text(words, role = nil, **options) = {ui: :text, text: words, role:, **options}.compact

  def status_badge(estimate)
    {ui: :badge, label: Estimate::STATUSES.fetch(estimate.status), tone: STATUS_TONES.fetch(estimate.status), dot: true}
  end

  # A small native form around one button, so it works without JavaScript.
  def action_form(label, url, method: :post, fields: {}, confirm: nil, **button)
    {ui: :form, url:, method:, data: ({"turbo-confirm" => confirm} if confirm),
     children: fields.map { |name, value| {ui: :hidden_field, name: name.to_s, value: value.to_s} } +
       [{ui: :button, type: :submit, label:, **button}]}.compact
  end

  def theme = cookies[:folio_theme] == "dark" ? "dark" : "light"

  def shell
    other = theme == "dark" ? "light" : "dark"
    links = [
      {label: "Estimates", href: estimates_path, icon: "layers", primary: true,
       current: controller_name == "estimates" && params[:status] != "sent"},
      {label: "Awaiting decision", href: estimates_path(status: "sent"), icon: "clock", primary: true,
       current: controller_name == "estimates" && params[:status] == "sent",
       badge: (awaiting_count.to_s if awaiting_count.positive?)}.compact
    ]
    {ui: :app_shell, scope: "shell", label: "Folio navigation",
     brand: {title: "Folio", detail: "Kestrel Lane Press", href: root_path, icon: "file-text"},
     groups: [{links:}],
     footer: [
       {ui: :person, label: current_user.name, detail: current_user.title},
       {ui: :stack, gap: :none, align: :start, children: [
         action_form("Use #{other} colors", appearance_path, method: :patch, fields: {theme: other}, variant: :ghost, size: :sm, icon: other == "dark" ? "moon" : "sun"),
         action_form("Switch person", session_path, method: :delete, variant: :ghost, size: :sm, icon: "log-out")
       ]}
     ]}
  end
end
