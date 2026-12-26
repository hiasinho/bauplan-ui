class SessionsController < ApplicationController
  skip_before_action :require_operator, only: %i[new create]
  before_action :redirect_signed_in, only: %i[new create]

  def new; end

  def create
    credentials = params.expect(session: %i[email password])
    @email = credentials[:email].to_s.strip.downcase
    operator = Operator.authenticate_by(email: @email, password: credentials[:password])
    if operator
      reset_session
      session[:operator_id] = operator.id
      redirect_to root_path, status: :see_other
    else
      flash.now[:alert] = "Check your email and password."
      render :new, status: :unprocessable_content
    end
  end

  def destroy
    reset_session
    redirect_to new_session_path, status: :see_other, notice: "You signed out."
  end

  private

  def redirect_signed_in
    redirect_to root_path if current_operator
  end
end
