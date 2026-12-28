ENV["RAILS_ENV"] = "test"
require_relative "../config/environment"
require "rails/test_help"

class ActiveSupport::TestCase
  setup do
    @ines = User.create!(name: "Ines Varga", role: "clerk")
    @tomas = User.create!(name: "Tomas Reyes", role: "clerk")
    @odile = User.create!(name: "Odile Brandt", role: "manager")
    @client = Client.create!(name: "Harbour Light Theatre", contact: "Priya Nandakumar")
  end

  def payload(lines: [["Programme", "2500", "0.085"]], **fields)
    {"client_id" => @client.id.to_s, "title" => "Autumn programme", "valid_until" => "2027-02-26", "tax_rate" => "8.25", "notes" => "",
     **fields.stringify_keys,
     "lines_attributes" => lines.map { |description, quantity, unit_price| {"description" => description, "quantity" => quantity, "unit_price" => unit_price} }}
  end

  def draft(clerk: @ines, **) = Worksheet.create!(user: clerk, payload: payload(**)).file!(send_it: false, edition: 0)
  def sent(clerk: @ines, **) = Worksheet.create!(user: clerk, payload: payload(**)).file!(send_it: true, edition: 0)
end

class ActionDispatch::IntegrationTest
  def sign_in(user) = post(session_path, params: {user_id: user.id})

  # The complete response: valid, connected markup as well as the right status.
  def assert_page(status)
    assert_response status
    assert_empty BauplanUI.lint_html(response.body, document: true)
  end

  def form_params(**) = {estimate: payload(**).then { |p| p.merge("lines_attributes" => p["lines_attributes"].each_with_index.to_h { |line, i| [i.to_s, line] }) }}
end
