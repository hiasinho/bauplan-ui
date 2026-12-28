# Demo sign-in: pick a named person. There are no passwords, so the app refuses
# to boot outside development and test (config/application.rb).
class SessionsController < ApplicationController
  skip_before_action :require_user

  def new
    @users = User.order(:id)
  end

  def create
    user = User.find(params.expect(:user_id))
    reset_session
    session[:user_id] = user.id
    redirect_to user.manager? ? estimates_path(status: "sent") : estimates_path, status: :see_other
  end

  def destroy
    reset_session
    redirect_to new_session_path, status: :see_other
  end
end
