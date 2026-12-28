require "test_helper"

class EstimatesTest < ActionDispatch::IntegrationTest
  test "sign in, then find estimates by text, status and client" do
    get root_path
    assert_redirected_to new_session_path
    follow_redirect!
    assert_page :success

    other = Client.create!(name: "100% Rag Paper Co", contact: "Lena")
    draft(title: "Posters")
    sent(title: "Labels", client_id: other.id.to_s)
    sign_in @tomas
    get estimates_path
    assert_page :success
    assert_select "table a", "Posters"
    assert_select "table a", "Labels"

    [{status: "sent"}, {client: other.id}, {q: "label"}, {q: "100%"}, {q: "e-#{Estimate.last.number}"}].each do |filter|
      get estimates_path(filter)
      assert_select "table a", {text: "Labels", count: 1}, filter.inspect
      assert_select "table a", {text: "Posters", count: 0}, filter.inspect
    end
    get estimates_path(q: "%_%")
    assert_page :success
    assert_select "table", 0
    get estimates_path(status: "nonsense", client: "999' OR 1")
    assert_page :success
  end

  test "an inherited DATABASE_URL never reaches this app" do
    assert_equal Rails.root.join("storage/test.sqlite3").to_s, File.expand_path(ActiveRecord::Base.connection_db_config.database, Rails.root)
    env = {"DATABASE_URL" => "sqlite3:/nonexistent/elsewhere.sqlite3", "PRIMARY_DATABASE_URL" => "sqlite3:/nonexistent/elsewhere.sqlite3"}
    path = IO.popen(env, [Rails.root.join("bin/rails").to_s, "runner", "print ActiveRecord::Base.connection_db_config.database"], &:read)
    assert_equal "storage/test.sqlite3", path
  end
end
